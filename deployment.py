"""Shared, backwards-compatible deployment paths and startup settings."""
from __future__ import annotations

import configparser
from dataclasses import dataclass
from pathlib import Path


ROOT = Path(__file__).resolve().parent
DEFAULT_FILE = 'deployment.ini'
LOCAL_FILE = 'deployment.local.ini'
ALLOWED = {
    'server': {'host', 'port', 'auth', 'secure_cookie'},
    'paths': {'database', 'automatic_backup_dir', 'manual_backup_dir'},
}


@dataclass(frozen=True)
class Deployment:
    host: str
    port: int
    auth: str
    secure_cookie: bool
    database: Path
    automatic_backup_dir: Path
    manual_backup_dir: Path
    config_files: tuple[Path, ...]

    @property
    def images(self) -> Path:
        return self.database.parent / 'images'

    def summary(self) -> dict:
        return {
            'config_files': [str(p) for p in self.config_files],
            'host': self.host, 'port': self.port, 'auth': self.auth,
            'secure_cookie': self.secure_cookie, 'database': str(self.database),
            'database_exists': self.database.is_file(),
            'images': str(self.images),
            'automatic_backup_dir': str(self.automatic_backup_dir),
            'manual_backup_dir': str(self.manual_backup_dir),
        }


def _overlap(first: Path, second: Path) -> bool:
    return first.is_relative_to(second) or second.is_relative_to(first)


def _path(value: str, base: Path) -> Path:
    path = Path(value).expanduser()
    return (base / path).resolve()


def load_deployment(config=None, *, root=ROOT, database=None, host=None,
                    port=None, auth=None, secure_cookie=None) -> Deployment:
    """Use built-in defaults, then the config file(s), then explicit CLI values.

    The default files are optional for older/unpackaged installs. An explicit
    --config must exist and is used instead of the two repository files.
    Selecting a different database on the CLI also isolates its automatic
    backups from configured production backup locations.
    """
    root = Path(root).resolve()
    server = {'host': '127.0.0.1', 'port': 8000, 'auth': 'demo', 'secure_cookie': False}
    configured_database = (root / 'data/freia.sqlite3').resolve()
    auto = manual = None
    files = ([Path(config).expanduser().resolve()] if config is not None else
             [p for p in (root / DEFAULT_FILE, root / LOCAL_FILE) if p.exists()])
    for file in files:
        parser = configparser.ConfigParser(interpolation=None)
        try:
            with file.open(encoding='utf-8-sig') as source:
                parser.read_file(source)
            if parser.defaults():
                raise ValueError(f'{file}: [DEFAULT] is not supported.')
            for section in parser.sections():
                if section not in ALLOWED:
                    raise ValueError(f'{file}: unknown section [{section}].')
                unknown = set(parser[section]) - ALLOWED[section]
                if unknown:
                    raise ValueError(f'{file}: unknown setting(s) in [{section}]: {", ".join(sorted(unknown))}.')
            if 'server' in parser:
                for key in ('host', 'auth'):
                    if key in parser['server']:
                        server[key] = parser['server'][key]
                if 'port' in parser['server']:
                    server['port'] = parser.getint('server', 'port')
                if 'secure_cookie' in parser['server']:
                    server['secure_cookie'] = parser.getboolean('server', 'secure_cookie')
            if 'paths' in parser:
                paths = parser['paths']
                if 'database' in paths:
                    if not paths['database']:
                        raise ValueError(f'{file}: database must not be blank.')
                    # A different database in a local override must not inherit
                    # another instance's explicitly configured backup locations.
                    selected = _path(paths['database'], file.parent)
                    if selected != configured_database:
                        auto = manual = None
                    configured_database = selected
                if 'automatic_backup_dir' in paths:
                    auto = _path(paths['automatic_backup_dir'], file.parent) if paths['automatic_backup_dir'] else None
                if 'manual_backup_dir' in paths:
                    manual = _path(paths['manual_backup_dir'], file.parent) if paths['manual_backup_dir'] else None
        except (OSError, configparser.Error, ValueError) as exc:
            raise ValueError(f'Cannot load deployment configuration {file}: {exc}') from exc

    chosen_database = Path(database).expanduser().resolve() if database is not None else configured_database
    if chosen_database != configured_database:
        auto = manual = None
    auto = (auto or chosen_database.parent / 'Backup').resolve()
    manual = (manual or root / 'backups').resolve()
    images = (chosen_database.parent / 'images').resolve()
    static = (root / 'static').resolve()
    if any(_overlap(path, static) for path in (chosen_database, images, auto, manual)):
        raise ValueError('Database, images and backup directories must be outside the public static directory.')
    if _overlap(auto, chosen_database) or _overlap(auto, images):
        raise ValueError('Automatic backup directory must be separate from the live database and images.')
    if _overlap(manual, auto) or _overlap(manual, images) or _overlap(manual, chosen_database):
        raise ValueError('Manual backup directory must be separate from automatic backups and live data.')

    for key, value in (('host', host), ('port', port), ('auth', auth), ('secure_cookie', secure_cookie)):
        if value is not None:
            server[key] = value
    if not server['host'] or not 0 <= server['port'] <= 65535 or server['auth'] not in ('demo', 'accounts'):
        raise ValueError('Invalid server host, port (0-65535), or auth mode (demo/accounts).')
    return Deployment(**server, database=chosen_database, automatic_backup_dir=auto,
                      manual_backup_dir=manual, config_files=tuple(files))
