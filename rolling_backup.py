"""Hourly, atomic daily snapshots with three-calendar-day retention.

Complete snapshots use freia-auto-YYYY-MM-DD.sqlite3; snapshots missing
originals use freia-incomplete-YYYY-MM-DD.sqlite3, without replacing or expiring
complete snapshots while the issue persists. Both use our shared JPEG pool. A manifest inside each database makes its publication one
atomic filesystem operation, including on Windows.
"""
from contextlib import closing
from datetime import datetime, timedelta
import hashlib
import json
import logging
from pathlib import Path
import re
import sqlite3
import tempfile
import threading

from backup_support import make_backup, referenced_photos, manifest_photo_lists

MANAGED = re.compile(r'freia-auto-(\d{4}-\d{2}-\d{2})\.sqlite3\Z')
INCOMPLETE = re.compile(r'freia-incomplete-(\d{4}-\d{2}-\d{2})\.sqlite3\Z')
PHOTO = re.compile(r'[a-f0-9]{64}\.jpg\Z')


def snapshot_manifest(db):
    if not db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='freia_backup_manifest'").fetchone():
        return None
    row = db.execute('SELECT payload FROM freia_backup_manifest WHERE id=1').fetchone()
    return json.loads(row[0]) if row else None


class RollingBackup:
    def __init__(self, store, *, directory=None):
        self.store = store
        self.directory = Path(directory).resolve() if directory is not None else store.path.resolve().parent / 'Backup'
        self.stop_event = threading.Event()
        self.thread = None
        self.lock = threading.Lock()
        self.state_lock = threading.Lock()
        self.last_attempt = None
        self.last_success = None  # Most recent COMPLETE backup, for old API clients.
        self.last_snapshot = None
        self.latest_path = None
        self.missing_photos = 0
        self.source_missing_photos = 0
        self.warning = None
        self.warning_key = None
        self.error = None
        # Inspect both kinds. Freshness follows the newest saved DB snapshot;
        # incomplete snapshots never advance the last-complete timestamp.
        saved = []
        for path in self.directory.glob('freia-*.sqlite3'):
            if not (MANAGED.fullmatch(path.name) or INCOMPLETE.fullmatch(path.name)):
                continue
            try:
                with closing(sqlite3.connect(path.as_uri()+'?mode=ro', uri=True)) as db:
                    manifest = snapshot_manifest(db)
                    if manifest is not None:
                        manifest_photo_lists(manifest, referenced_photos(db))
                if manifest:
                    created = datetime.fromisoformat(manifest['created_at'])
                    if created.tzinfo is not None:
                        saved.append((created, path, manifest))
            except (OSError, TypeError, ValueError, KeyError, sqlite3.Error):
                continue
        saved.sort(key=lambda row: row[0], reverse=True)
        for _, _, manifest in saved:
            if not manifest.get('missing_images'):
                self.last_success = manifest['created_at']
                break
        if saved:
            _, self.latest_path, manifest = saved[0]
            self._record_snapshot(manifest, log=False)

    def _record_snapshot(self, manifest, log=True):
        missing = tuple(manifest.get('missing_images', []))
        source_missing = tuple(manifest.get('source_missing_images', []))
        if missing:
            warning = ('Database snapshot saved, but '+str(len(missing))+
                       ' referenced photo(s) are missing. Copy the original images folder from the source instance. '
                       'Complete backups are protected until a complete backup succeeds.')
        elif source_missing:
            warning = ('Backup complete using verified copies from the backup photo pool. '+str(len(source_missing))+
                       ' original photo(s) are still missing from the live images folder.')
        else:
            warning = None
        with self.state_lock:
            self.last_snapshot = manifest['created_at']
            self.missing_photos = len(missing)
            self.source_missing_photos = len(source_missing)
            self.warning = warning
            self.error = None
            if not missing:
                self.last_success = manifest['created_at']
        # Expected missing originals produce one concise warning when the set
        # changes, rather than a traceback every minute or every hourly refresh.
        key = (missing, source_missing)
        if log and warning and key != self.warning_key:
            logging.warning('Automatic FREIA backup: %s', warning)
        if log:
            self.warning_key = key

    def status(self):
        with self.state_lock:
            return {'enabled': True, 'last_success': self.last_success, 'last_snapshot': self.last_snapshot,
                    'missing_photos': self.missing_photos, 'source_missing_photos': self.source_missing_photos,
                    'warning': self.warning, 'error': self.error,
                    'interval_minutes': 60, 'retention_days': 3, 'running': self.lock.locked()}

    def run_due(self, now=None):
        """Return True after publication; failures keep all existing snapshots."""
        now = now or datetime.now().astimezone()
        if not self.lock.acquire(blocking=False):
            return False
        try:
            if self.last_attempt and 0 <= (now-self.last_attempt).total_seconds() < 60:
                return False
            today = self.directory / ('freia-auto-'+now.date().isoformat()+'.sqlite3')
            if self.last_snapshot and self.latest_path and self.latest_path.is_file():
                age = (now-datetime.fromisoformat(self.last_snapshot)).total_seconds()
                if 0 <= age < 3600 and datetime.fromisoformat(self.last_snapshot).astimezone(now.tzinfo).date() == now.date():
                    return False
            self.last_attempt = now
            manifest, self.latest_path = self._snapshot(today, now)
            self._record_snapshot(manifest)
            self._prune(now.date(), preserve_complete=bool(manifest.get('missing_images')))
            return True
        except Exception:
            logging.exception('Automatic FREIA backup failed; previous snapshots are retained.')
            with self.state_lock:
                self.error = 'Automatic backup or retention failed. Check the server log.'
            return False
        finally:
            self.lock.release()

    def _snapshot(self, output, now):
        self.directory.mkdir(parents=True, exist_ok=True, mode=0o700)
        # Temporary files stay on the destination volume for atomic replacement.
        with tempfile.NamedTemporaryFile(prefix='.pending-', suffix='.sqlite3', dir=self.directory, delete=False) as f:
            pending = Path(f.name)
        pending.unlink()
        sidecar = pending.with_suffix('.sqlite3.manifest.json')
        try:
            # Photo creation/deletion uses the same SQLite write lock. Hold it
            # through the DB copy and photo copy so snapshot references stay valid.
            with closing(self.store.connect()) as guard:
                guard.execute('BEGIN IMMEDIATE')
                try:
                    make_backup(self.store.path, pending, self.directory/'images', allow_missing_photos=True)
                finally:
                    guard.rollback()
            manifest = json.loads(sidecar.read_text(encoding='utf-8'))
            manifest.pop('database_sha256', None)
            if manifest.get('missing_images'):
                output = self.directory/('freia-incomplete-'+now.date().isoformat()+'.sqlite3')
            manifest.update(database=output.name, schema_version=2, created_at=now.isoformat(timespec='seconds'))
            with closing(sqlite3.connect(pending)) as db:
                db.execute('CREATE TABLE IF NOT EXISTS freia_backup_manifest (id INTEGER PRIMARY KEY, payload TEXT NOT NULL)')
                db.execute('INSERT OR REPLACE INTO freia_backup_manifest VALUES (1,?)', (json.dumps(manifest),))
                db.commit()
                if db.execute('PRAGMA integrity_check').fetchone()[0] != 'ok':
                    raise ValueError('New snapshot failed SQLite integrity check.')
                manifest_photo_lists(manifest, referenced_photos(db))
            # Flush completed bytes before replacing today's known-good snapshot.
            with pending.open('r+b') as f:
                __import__('os').fsync(f.fileno())
            pending.replace(output)
            return manifest, output
        finally:
            pending.unlink(missing_ok=True)
            sidecar.unlink(missing_ok=True)

    def _prune(self, today, preserve_complete=False):
        cutoff = today-timedelta(days=2)
        retained, expired = [], []
        for path in self.directory.iterdir():
            complete = MANAGED.fullmatch(path.name)
            partial = INCOMPLETE.fullmatch(path.name)
            if not (complete or partial):
                continue
            day = datetime.strptime((complete or partial)[1], '%Y-%m-%d').date()
            if complete and preserve_complete:
                retained.append(path) # Never age out a complete backup after an incomplete one.
            elif cutoff <= day <= today and not (partial and day == today and not preserve_complete):
                retained.append(path)
            else:
                expired.append(path)
        # Validate every retained snapshot before deleting snapshots or images.
        keep = set()
        for path in retained:
            with closing(sqlite3.connect(path.as_uri()+'?mode=ro', uri=True)) as db:
                manifest = snapshot_manifest(db)
                if db.execute('PRAGMA integrity_check').fetchone()[0] != 'ok' or not manifest:
                    raise ValueError('Retained backup is invalid; pruning stopped.')
                available, _ = manifest_photo_lists(manifest, referenced_photos(db))
                keep.update(available)
        for filename in keep:
            image = self.directory/'images'/filename
            if not PHOTO.fullmatch(filename) or not image.is_file() or hashlib.sha256(image.read_bytes()).hexdigest() != filename[:-4]:
                raise ValueError('Retained backup photo is invalid; pruning stopped.')
        for path in expired:
            path.unlink()
        for path in (self.directory/'images').glob('*.jpg'):
            if PHOTO.fullmatch(path.name) and path.name not in keep:
                path.unlink()

    def start(self):
        if self.thread is not None:
            return
        def worker():
            while not self.stop_event.is_set():
                self.run_due()
                self.stop_event.wait(30)
        self.thread = threading.Thread(target=worker, name='FREIA-backup', daemon=True)
        self.thread.start()

    def stop(self):
        self.stop_event.set()
        if self.thread:
            self.thread.join()
