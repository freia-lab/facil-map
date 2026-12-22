# Older version migration notes

FREIA v0.14.0 has no new database migration relative to v0.13.3. Follow the
[upgrade checklist](../UPDATING.txt) and preserve the entire data directory,
including images, before upgrading from any older release. Migrations on first
startup are not a substitute for an independent pre-upgrade backup.

This document retains operationally relevant compatibility notes, rather than
duplicating the chronological interface changelog.

- **v0.7:** Existing accounts keep their usernames, hashes and roles. Existing
  users are initially active and not forced to change passwords solely because
  of the migration. New account flags and an audit table are added. A one-time
  pre-v0.7 SQLite snapshot precedes the account migration. No account is
  automatically promoted; the first administrator can be designated with
  `--set-role USERNAME --role admin` against the correct database.
- **v0.8:** Optional per-segment floor assignments are added to line geometry.
  Existing single-floor coordinates and histories remain valid. Older releases
  do not understand these new assignments; refresh all clients before editing
  multi-floor lines, and do not downgrade against the same modified database.
- **v0.9:** Private records and asset permissions are introduced. A pre-v0.9
  migration snapshot is created. Existing objects and assets remain shared;
  existing identities, IDs and history are retained. The CSV `visibility`
  column is optional. Full backups contain private material and require
  access restrictions. Demo display names do not provide private access.
- **v0.10:** Layer hierarchy and Trash retain objects' existing IDs and
  definitions. Parent/inheritance metadata is stored with layer revisions.
- **v0.11:** Stable internal account IDs are added and ownership is preserved.
  Legacy verification states become unassigned operational status; historical
  revisions remain intact and migrated live records receive new revisions.
  A pre-v0.11 database snapshot is created. The first upgraded browser needs
  a manual hard refresh before it can use subsequent update notifications.
  CSV status values are blank, `working`, `warning`, and `out-of-order`.
- **v0.12:** Existing records default to no access restriction. CSV gains the
  optional `permission_required` Boolean. Old releases have a narrower allowed
  placement margin than this version.
- **v0.13:** Coordinate origin changes displayed/entered coordinates, not stored
  geometry. Automatic snapshots begin; keep `Backup/` reserved and ensure
  local disk space and write permissions. v0.13.1 fixes missing-original handling
  for backups without discarding references. See [deployment and operations](deployment.md).
- **v0.13.2–v0.14.0:** No additional database or floor-registration migration is
  introduced. Preserve data, restart and refresh clients as usual.

For a downgrade, restore a complete backup from before the upgrade to a separate
location and use code matching that backup. Never assume that old code can read
data saved by a newer release. [CHANGELOG.md](../CHANGELOG.md) covers user-visible
release changes; older detailed instructions can also be recovered from Git.
