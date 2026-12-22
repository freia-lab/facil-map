# Deployment and operations

This document describes the existing application. It does not configure or
change the live instance, TLS, a system service, or database paths. For upgrades,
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

The default server address is `127.0.0.1:8000`. `--data` selects a database;
its default is `data/freia.sqlite3` relative to the application root. The server
prints the resolved database path at startup. Always retain the existing
production `--data` argument (if any), working directory, flags and environment.

Relative to the directory containing the selected database:

| Item | Purpose |
|---|---|
| `freia.sqlite3` (or selected filename) | Objects, revisions, layers, accounts, documents, uploaded plans and their configuration |
| `images/` | Original processed photos and generated thumbnails |
| `Backup/` | Automatic daily database snapshots and shared photo pool |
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
application's `backups/` directory. When no image store is specified, it defaults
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

Normal startup enables automatic backups beside the live database in `Backup/`.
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
