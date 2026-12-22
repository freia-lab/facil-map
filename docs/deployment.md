# Deployment and operations

This document describes the application's deployment configuration. It does not
automatically move live data, provision TLS, or install a system service. For upgrades,
follow [UPDATING.txt](../UPDATING.txt).

## Runtime and data layout

Run the app with Python 3.10+ and the Pillow version in `requirements.txt`.
No Node.js, external database server, or frontend build is required.

For Linux, if setting up a new virtual environment:

```sh
python3 -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements.txt
```

On Ubuntu/Debian, installing `python3-venv` may be necessary. Use the existing
environment on an established installation; do not create or replace it for a
routine source-only update.

## Deployment configuration file

[`deployment.ini`](../deployment.ini) describes the default paths and server
settings. Its active defaults match earlier releases. The proposed Linux
directory layout is included as comments, not activated.

- For an instance-specific configuration, create `deployment.local.ini` in the
  app folder with only the sections/keys to override. Git ignores this file.
- Alternatively, use an explicit external file, for example
  `python server.py --config /etc/freia/deployment.ini`. This selects that file
  directly, with built-in defaults for omitted values; it does not read the
  two app-folder INI files. Relative paths refer to the file containing them.
- Startup, manual backup and restore support the same `--config` option. The
  existing command-line `--host`, `--port`, `--auth`, `--data`, and
  `--secure-cookie` flags override configuration values. Use `--no-secure-cookie`
  to explicitly disable a configured secure-cookie setting.
- An explicitly selected different `--data` path uses an automatic backup
  directory beside that database and the legacy manual-backup default, rather
  than inheriting another instance's custom backup locations. To use external
  backup paths, set the actual database path in the same instance configuration.
- Invalid or missing explicitly selected configuration files fail before the
  database is opened. Inspect resolved settings without creating a database or
  starting the application:

  ```sh
  python server.py --show-config
  python server.py --config /etc/freia/deployment.ini --show-config
  ```

  Include your usual command-line arguments in this check. `database_exists`
  should be `true` for an existing installation. On restart the server prints
  the resolved database, photo and automatic backup paths.

The default server address remains `127.0.0.1:8000`, and the default database is
`data/freia.sqlite3` relative to the application root. The proposed layout is:

| Path | Purpose |
|---|---|
| `/opt/freia/` | Application code, bundled assets and operational scripts |
| `/var/lib/freia/` | Live SQLite file, photo directory and migration snapshots |
| `/etc/freia/deployment.ini` | Instance configuration selected with `--config` |
| `/var/backups/freia/automatic/` | Rolling snapshots and shared photo pool |
| `/var/backups/freia/manual/` | Manual snapshots and their photo pool |
| `/etc/systemd/system/` | Service definition, managed separately |

Changing a path does **not** move existing files. Stop the app, make and verify a
complete backup, copy the existing database and adjacent `images/` to the new
location, and preserve the existing automatic/manual backup pools if relocating
them (keep each snapshot with its manifest and pool). Check directory ownership,
permissions, and the resolved settings before restarting. A missing database
will be initialized as a fresh installation; verify the existing database file
is present at the chosen path before starting. Use separate backup directories
for each instance. Keep the existing production flags and environment until a
deliberate migration is scheduled.

Relative to the directory containing the selected database:

| Item | Purpose |
|---|---|
| `freia.sqlite3` (or selected filename) | Objects, revisions, layers, accounts, documents, uploaded plans and their configuration |
| `images/` | Original processed photos and generated thumbnails |
| `Backup/` | Default automatic daily database snapshots and shared photo pool (configurable) |
| `*.pre-v*.sqlite3`, when present | One-time database migration snapshots |

Keep the complete data directory on local persistent storage. Do not copy just
the SQLite file when relocating an instance. Keep live data and full backups
out of Git. Do not put files with real facility information under the web root
`static/`, except deliberately approved published assets.

## Shared hosting and accounts

The local demo uses display names, not authenticated users. Shared hosting
requires `--auth accounts`. The app permits read-only viewing without a login;
restrict network access to the intended audience using the approved intranet
network or an access-controlled proxy.

For a **new** installation only, from the app's Python environment:

```sh
python server.py --data /path/to/freia.sqlite3 --create-user USERNAME
python server.py --data /path/to/freia.sqlite3 --set-role USERNAME --role admin
python server.py --data /path/to/freia.sqlite3 --host 0.0.0.0 --auth accounts
```

Choose the host binding appropriate to the existing network/proxy setup; use a
loopback listener for a reverse proxy on the same host if direct access is not
needed. Use `--secure-cookie` when serving through a correctly configured HTTPS
reverse proxy. Preserve the Host header and forward the entire site, including
`/api/`, `/assets/` and `/media/`. Coordinate DNS, firewall, TLS certificate
renewal and process supervision with UU IT. This repository does not install
or configure them automatically. Organisational SSO is not integrated.

Accounts use salted PBKDF2 hashes. `--create-user` also resets an existing
account's password, reactivates it, and revokes existing sessions while retaining
its role. Do not run that command merely to upgrade the application. An existing
admin can use Account > Manage users for routine account management. After a
role change, the user must sign in again. Refer to the [user guide](../README.md)
for account and private-object behaviour.

## Docker (optional)

For a fresh container installation:

```sh
docker compose build
docker compose run --rm map python server.py --data /data/freia.sqlite3 --create-user USERNAME
docker compose run --rm map python server.py --data /data/freia.sqlite3 --set-role USERNAME --role admin
docker compose up -d
```

The `map-data` volume contains the database and photos. Preserve it when
rebuilding or replacing containers; do not remove the volume to update code.
For upgrades, back up the volume data and rebuild using the existing Compose
configuration. Building requires access to the Python base image and Pillow;
normal app operation requires no public Internet connection. The provided
Compose configuration does not set up HTTPS.

## Manual backups

Create an independent backup before each upgrade, database operation or move:

```sh
python scripts/backup.py --data /path/to/freia.sqlite3 --output /safe/backup/snapshot.sqlite3 --image-store /safe/backup/images
```

The backup script can run while FREIA is running; keeping the server stopped
during a maintenance backup also prevents further edits. The script produces a
SQLite snapshot, a `.sqlite3.manifest.json` sidecar and the referenced original
photos. When no output is specified, the manual backup defaults to the
configured manual backup directory (the application's `backups/` by default). When no image store is specified, it defaults
to `images/` beside the snapshot. Choose a new snapshot filename each time.
Unchanged hash-named photos are reused in the same pool; thumbnails are not
backed up. Keep the snapshot, manifest and photo pool together.

For containers, adapt the paths to the persistent backup destination:

```sh
docker compose exec map python scripts/backup.py --data /data/freia.sqlite3 --output /data/backups/snapshot.sqlite3 --image-store /data/backups/images
```

A local backup alone does not protect against host or disk failure. Maintain
protected off-host copies using an approved UU storage/backup mechanism. Backups
contain private records, account data and attachment content; limit access to
authorized operators. Do not use the app's reserved automatic `Backup/` directory
for manual backups.

## Automatic backups and retention

Normal startup enables automatic backups in the configured automatic directory,
`Backup/` beside the live database by default.
There is a snapshot for today (updated about hourly while running) and the
previous two calendar dates, according to server-local time. Offline days have
no snapshots. Automatic snapshots are named `freia-auto-YYYY-MM-DD.sqlite3`.
They embed their own manifests and share `Backup/images/` for the required
original JPEGs, including those referenced by historical object revisions.

Successful backups validate required files and publish the snapshot atomically.
Expired snapshots and photos no longer required by retained snapshots are
pruned only after successful validation/publication. Failed backups preserve
previous good snapshots and retry. Administrators can check Settings > Backup
status and the server log for status or failure details.

Automatic backup retention does not prune live object revision history.

### Missing originals and incomplete snapshots

Copying a database without its `images/` directory may leave missing originals,
even for photos referenced only in historical revisions. Documents and uploaded
drawings are already stored inside SQLite. An automatic backup can reuse a
verified photo that is available in the backup pool. Otherwise it saves an
explicitly incomplete `freia-incomplete-YYYY-MM-DD.sqlite3` snapshot while
preserving all references. Incomplete snapshots never replace complete ones.

Complete backups remain protected from age-based deletion while the issue
persists. Up to three calendar days of incomplete snapshots are retained
separately, so counts may temporarily exceed three. Normal retention resumes on
the next complete backup. A complete snapshot may still report that originals
are missing from the live photo directory if they were recovered from the pool.
Copy the original hash-named JPEGs from the source instance into the live
`images/` directory, preserving existing files; the next backup rechecks them.

The manual backup script is strict by default; `--allow-missing-photos` permits
explicitly incomplete snapshots. It does not bypass unexpected corruption or
missing files in a backup pool, and does not remove photo references.

## Restoration

Stop the server before restoring. Keep the snapshot and its required image pool
together (and the sidecar manifest for manually created snapshots). Specify the
actual target database explicitly, preferably rehearsing on a separate instance:

```sh
python scripts/restore.py /safe/backup/snapshot.sqlite3 --data /path/to/freia.sqlite3
```

For an automatic snapshot, provide the `Backup/freia-auto-YYYY-MM-DD.sqlite3`
path and retain the adjacent `Backup/images/` directory. The restore tool
validates SQLite integrity and required photo hashes, preserves a before-restore
backup of any existing target, restores original JPEGs, and lets the app
regenerate thumbnails. It accepts both embedded and sidecar manifests. Older
snapshots without photo references may not have a photo manifest.

Only use `--allow-missing-photos` when explicitly accepting the missing originals
recorded in an incomplete snapshot's manifest. This is not a way to bypass
unexpected corruption or missing pooled photos; missing references remain intact.
The existing target's preservation snapshot can also be marked incomplete.

Restart the service using its normal configuration and check both floors,
objects, accounts, photos, documents and backup status. Users sign in again
after a server restart. App CSV/JSON exports are not full disaster-recovery
backups.
