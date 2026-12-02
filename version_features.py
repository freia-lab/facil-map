"""v0.11 migration, operational status and atomic property batches."""
import json
import sqlite3
import uuid
from server import APIError, now, text_field, validate_object

VERSION = '0.13.3'
STATUSES = {'', 'working', 'warning', 'out-of-order'}
LEGACY_STATUSES = {'sample', 'unverified', 'verified', 'out-of-service'}


def status(value):
    # Old CSVs and restored revisions remain usable, without interpreting
    # verification as evidence that equipment is in working order.
    if isinstance(value, str) and value in LEGACY_STATUSES:
        return ''
    if not isinstance(value, str) or value not in STATUSES:
        raise APIError(400, 'Choose In working order, Warning or Out of order.')
    return value


def initialize(store):
    with store.connect() as db:
        if db.execute("SELECT 1 FROM metadata WHERE key='v011_initialized'").fetchone():
            return
        backup = store.path.with_name(store.path.stem + '.pre-v0.11.sqlite3')
        if not backup.exists():
            with sqlite3.connect(backup) as target:
                db.backup(target)
        db.execute('BEGIN IMMEDIATE')
        cols = {r['name'] for r in db.execute('PRAGMA table_info(objects)')}
        if 'owner_id' not in cols:
            db.execute('ALTER TABLE objects ADD COLUMN owner_id TEXT')
        for row in db.execute('SELECT * FROM objects').fetchall():
            payload = json.loads(row['payload'])
            owner = db.execute('SELECT user_id FROM users WHERE username=?', (row['owner'],)).fetchone()
            owner_id = owner[0] if owner else None
            db.execute('UPDATE objects SET owner_id=? WHERE id=?', (owner_id, row['id']))
            if payload.get('status', '') in LEGACY_STATUSES:
                payload['status'] = ''
                raw = json.dumps(payload, ensure_ascii=False)
                stamp, version = now(), row['version'] + 1
                db.execute('UPDATE objects SET payload=?,version=?,updated_at=?,updated_by=? WHERE id=?',
                           (raw, version, stamp, 'System', row['id']))
                db.execute('INSERT INTO revisions(object_id,version,action,payload,deleted,changed_at,changed_by) VALUES (?,?,?,?,?,?,?)',
                           (row['id'], version, 'migrate-status', raw, row['deleted'], stamp, 'System'))
        db.execute("INSERT INTO metadata VALUES ('v011_initialized','1')")


def edit_batch(store, actor, items, changes, overwrite_mixed=None, session=None):
    from privacy import require_read
    if not isinstance(items, list) or not 1 <= len(items) <= 5000:
        raise APIError(400, 'Select 1–5,000 objects.')
    if any(not isinstance(i, dict) or not isinstance(i.get('id'), str) or type(i.get('version')) is not int for i in items):
        raise APIError(400, 'Select current object versions.')
    if len({i['id'] for i in items}) != len(items):
        raise APIError(400, 'Select each object once.')
    allowed = {'category', 'status', 'icon', 'tags', 'description', 'permission_required'}
    if not isinstance(changes, dict) or not changes or set(changes) - allowed:
        raise APIError(400, 'Choose supported fields to change.')
    if not isinstance(overwrite_mixed, list) or any(not isinstance(k, str) or k not in allowed for k in overwrite_mixed):
        raise APIError(400, 'Review the fields being replaced.')
    for key in ('tags', 'description'):
        if key not in changes:
            continue
        c = changes[key]
        modes = ('replace', 'add', 'remove') if key == 'tags' else ('replace', 'append')
        if not isinstance(c, dict) or c.get('mode') not in modes:
            raise APIError(400, 'Choose a valid operation for ' + key + '.')
        if key == 'tags':
            if not isinstance(c.get('values'), list) or len(c['values']) > 30:
                raise APIError(400, 'Use up to 30 keywords.')
            for value in c['values']:
                text_field(value, 'keyword', 100, True)
        else:
            text_field(c.get('value'), 'description', 10000)
    batch_id = str(uuid.uuid4())
    with store.connect() as db:
        db.execute('BEGIN IMMEDIATE')
        if session is not None:
            from accounts import require_current
            require_current(db, session)
        layers = store.list_layers(db=db)
        records = [require_read(store.get(i['id'], db), actor) for i in items]
        if any(o['deleted'] or o['version'] != i['version'] for o, i in zip(records, items)):
            raise APIError(409, 'A selected object changed. Reload and review the selection. Nothing was changed.')
        if 'icon' in changes and any(o['geometry']['type'] != 'point' for o in records):
            raise APIError(400, 'Icon can only be batch edited when every selected object is a point.')
        mixed = []
        for key, value in changes.items():
            destructive = key not in ('tags', 'description') or value['mode'] == 'replace'
            if destructive and len({json.dumps(o.get(key,False) if key=='permission_required' else o.get(key), sort_keys=True) for o in records}) > 1:
                mixed.append(key)
        if set(mixed) - set(overwrite_mixed):
            raise APIError(409, 'Confirm replacement of fields with mixed values. Nothing was changed.', mixed_fields=mixed)
        # Validate every resulting record before writing any of them.
        prepared = []
        for o in records:
            p = dict(o)
            for key, value in changes.items():
                if key == 'tags':
                    tags = list(dict.fromkeys(t.strip() for t in value['values']))
                    p[key] = tags if value['mode'] == 'replace' else list(dict.fromkeys(o[key] + tags)) if value['mode'] == 'add' else [t for t in o[key] if t not in tags]
                elif key == 'description':
                    text = value['value'].strip()
                    p[key] = text if value['mode'] == 'replace' else '\n\n'.join(t for t in (o[key], text) if t)
                else:
                    p[key] = value
            prepared.append(validate_object(p, layers))
        result, changed = [], 0
        for o, payload in zip(records, prepared):
            if payload == validate_object(o, layers):
                result.append(o)
                continue
            result.append(store.write(db, o['id'], payload, actor, 'batch-edit', o['version'] + 1, False))
            db.execute('UPDATE revisions SET batch_id=? WHERE object_id=? AND version=?', (batch_id, o['id'], o['version'] + 1))
            changed += 1
    return {'objects': result, 'changed': changed, 'batch_id': batch_id}


def api(h, method, path):
    if path == '/api/version' and method == 'GET':
        h.respond(200, {'version': VERSION, 'build': VERSION})
        return True
    if path == '/api/object-batch-edit' and method == 'POST':
        from privacy import require_read, viewer
        session = h.session() if h.server.auth=='accounts' else None
        actor, body = h.actor(), h.body(1_000_000)
        items = body.get('objects')
        # Demo names do not grant access to private records.
        for item in items if isinstance(items, list) else []:
            if isinstance(item, dict) and isinstance(item.get('id'), str):
                require_read(h.server.store.get(item['id']), viewer(h))
        h.respond(200, edit_batch(h.server.store, actor, items, body.get('changes'), body.get('overwrite_mixed', []), session=session))
        return True
    return False
