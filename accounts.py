"""Local account administration. Never return or audit passwords/hashes."""
import hashlib
import hmac
import json
import uuid
from urllib.parse import parse_qs, urlsplit
import secrets
import sqlite3
import time
from server import APIError, now, text_field


def initialize(store):
    with store.connect() as db:
        cols = {r['name'] for r in db.execute('PRAGMA table_info(users)')}
        if 'session_epoch' not in cols and db.execute('SELECT 1 FROM users LIMIT 1').fetchone():
            target = store.path.with_name(store.path.stem + '.pre-v0.7.sqlite3')
            if not target.exists():
                with sqlite3.connect(target) as backup:
                    db.backup(backup)
        for name, definition in [('active','INTEGER NOT NULL DEFAULT 1'),
                                 ('must_change_password','INTEGER NOT NULL DEFAULT 0'),
                                 ('session_epoch','INTEGER NOT NULL DEFAULT 1'),
                                 ('account_version','INTEGER NOT NULL DEFAULT 1')]:
            if name not in cols:
                db.execute('ALTER TABLE users ADD COLUMN ' + name + ' ' + definition)
        if 'user_id' not in cols:
            target = store.path.with_name(store.path.stem + '.pre-v0.11.sqlite3')
            if not target.exists():
                with sqlite3.connect(target) as backup:db.backup(backup)
            db.execute('ALTER TABLE users ADD COLUMN user_id TEXT')
        for row in db.execute('SELECT username FROM users WHERE user_id IS NULL').fetchall():
            db.execute('UPDATE users SET user_id=? WHERE username=?',(str(uuid.uuid4()),row[0]))
        db.execute('CREATE UNIQUE INDEX IF NOT EXISTS users_identity ON users(user_id)')
        db.execute('''CREATE TABLE IF NOT EXISTS account_events(
            seq INTEGER PRIMARY KEY AUTOINCREMENT, actor TEXT NOT NULL,
            username TEXT NOT NULL, action TEXT NOT NULL, changed_at TEXT NOT NULL)''')
        db.execute('CREATE TABLE IF NOT EXISTS pending_photo_deletions(id TEXT PRIMARY KEY)')


def password_hash(password):
    if not isinstance(password, str) or not 10 <= len(password) <= 2000:
        raise APIError(400, 'Use a password of 10–2000 characters.')
    salt = secrets.token_hex(16)
    return salt, hashlib.pbkdf2_hmac('sha256', password.encode(), bytes.fromhex(salt), 310000).hex()


def matches(row, password):
    salt = row['salt'] if row else '0' * 32
    actual = hashlib.pbkdf2_hmac('sha256', password.encode(), bytes.fromhex(salt), 310000).hex()
    return bool(row and hmac.compare_digest(actual, row['password_hash']))


def account(store, username, db=None):
    if db is None:
        with store.connect() as conn:
            return account(store, username, conn)
    row = db.execute('''SELECT u.*, EXISTS(SELECT 1 FROM admin_users a WHERE a.username=u.username) AS is_admin
                        FROM users u WHERE username=?''', (username,)).fetchone()
    return dict(row) if row else None


def public(row):
    return {'username':row['username'], 'role':'admin' if row['is_admin'] else 'editor',
            'active':bool(row['active']), 'must_change_password':bool(row['must_change_password']),
            'version':row['account_version']}


def require_current(db, session):
    row = db.execute('SELECT * FROM users WHERE username=?', (session['username'],)).fetchone()
    if not row or not row['active'] or row['must_change_password'] or row['user_id'] != session.get('user_id') or row['session_epoch'] != session.get('epoch'):
        raise APIError(401, 'Your account changed. Sign in again.')


def event(db, actor, username, action):
    db.execute('INSERT INTO account_events(actor,username,action,changed_at) VALUES (?,?,?,?)',
               (actor, username, action, now()))


def rename_identity(db, old, new_name):
    if any(r[0].casefold() == new_name.casefold() and r[0] != old['username'] for r in db.execute('SELECT username FROM users')):
        raise APIError(409, 'That username already exists.')
    previous = old['username']
    # Ownership labels follow the stable account ID; author/date snapshots stay intact.
    db.execute('UPDATE users SET username=? WHERE user_id=?', (new_name, old['user_id']))
    db.execute('UPDATE admin_users SET username=? WHERE username=?', (new_name, previous))
    db.execute('UPDATE asset_grants SET username=? WHERE username=?', (new_name, previous))
    for row in db.execute('SELECT id,payload FROM objects WHERE owner_id=?', (old['user_id'],)).fetchall():
        payload = json.loads(row['payload']);payload['owner'] = new_name
        db.execute('UPDATE objects SET owner=?,payload=? WHERE id=?', (new_name, json.dumps(payload, ensure_ascii=False), row['id']))
    for row in db.execute('SELECT seq,payload FROM revisions').fetchall():
        payload = json.loads(row['payload'])
        if payload.get('owner') == previous:
            payload['owner'] = new_name
            db.execute('UPDATE revisions SET payload=? WHERE seq=?', (json.dumps(payload, ensure_ascii=False), row['seq']))
    db.execute('UPDATE import_batches SET actor=? WHERE actor=?', (new_name, previous))


def deletion_target(db, store, session, data):
    administrator = account(store, session['username'], db)
    if not administrator or not administrator['active'] or not administrator['is_admin'] or administrator['must_change_password'] or administrator['session_epoch'] != session['epoch'] or administrator['user_id'] != session.get('user_id'):
        raise APIError(403, 'Administrator access required. Sign in again.')
    username = text_field(data.get('username'), 'username', 100, True)
    row = account(store, username, db)
    if not row:raise APIError(404, 'Account not found.')
    if row['user_id'] == administrator['user_id']:raise APIError(409, 'You cannot permanently remove your own account.')
    if type(data.get('version')) is not int or data['version'] != row['account_version']:
        raise APIError(409, 'This account changed. Reload the list before removing it.')
    if row['active'] and row['is_admin'] and db.execute('SELECT COUNT(*) FROM users JOIN admin_users USING(username) WHERE active=1').fetchone()[0] <= 1:
        raise APIError(409, 'Keep at least one active administrator.')
    return row


def remove_account(store, session, data):
    """Purge private records and orphaned private assets; preserve shared history."""
    with store.connect() as db:
        db.execute('BEGIN IMMEDIATE')
        row = deletion_target(db, store, session, data)
        username, uid = row['username'], row['user_id']
        ids = [r[0] for r in db.execute("SELECT id FROM objects WHERE visibility='private' AND owner_id=?", (uid,))]
        if type(data.get('confirm_private_count')) is not int or data['confirm_private_count'] != len(ids):
            raise APIError(409, 'The private object count changed. Review removal again. Nothing was deleted.')
        assets = {(r['kind'], r['id']) for r in db.execute('SELECT kind,id FROM asset_grants WHERE username=?', (username,))}
        for oid in ids:
            for r in db.execute('SELECT payload FROM revisions WHERE object_id=?', (oid,)):
                p = json.loads(r[0])
                assets.update((kind, a['id']) for kind, key in [('photo','photos'), ('document','documents')] for a in p.get(key, []))
            db.execute('DELETE FROM revisions WHERE object_id=?', (oid,))
            db.execute('DELETE FROM objects WHERE id=?', (oid,))
        # A newly-created account with this name must not read pre-publication history.
        tombstone = 'deleted-account:' + uid
        for table, key in [('objects', 'id'), ('revisions', 'seq')]:
            for r in db.execute('SELECT '+key+',payload FROM '+table).fetchall():
                p = json.loads(r['payload'])
                if p.get('owner') == username:
                    p['owner'] = tombstone
                    db.execute('UPDATE '+table+' SET payload=? WHERE '+key+'=?', (json.dumps(p, ensure_ascii=False), r[key]))
        db.execute('UPDATE objects SET owner=?,owner_id=NULL WHERE owner_id=?', (tombstone, uid))
        db.execute('DELETE FROM asset_grants WHERE username=?', (username,))
        references = set()
        for table in ('objects', 'revisions'):
            for r in db.execute('SELECT payload FROM '+table):
                p = json.loads(r[0])
                references.update((kind, a['id']) for kind, key in [('photo','photos'), ('document','documents')] for a in p.get(key, []))
        for kind, pid in assets - references:
            # Another uploader's grants or prior publication keep a shared asset alive.
            if db.execute('SELECT 1 FROM asset_grants WHERE kind=? AND id=?', (kind,pid)).fetchone() or db.execute('SELECT 1 FROM public_assets WHERE kind=? AND id=?', (kind,pid)).fetchone():continue
            db.execute('DELETE FROM '+('photos' if kind=='photo' else 'documents')+' WHERE id=?', (pid,))
            if kind == 'photo':
                db.execute('INSERT OR IGNORE INTO pending_photo_deletions VALUES (?)', (pid,))
        db.execute('DELETE FROM import_batches WHERE actor=?', (username,))
        db.execute('DELETE FROM admin_users WHERE username=?', (username,))
        db.execute('DELETE FROM users WHERE user_id=?', (uid,))
        event(db, session['username'], username, 'permanently-remove:'+str(len(ids))+'-private-objects')
    cleanup_photo_files(store)
    return {'user_id':uid, 'private_count':len(ids)}


def cleanup_photo_files(store):
    # File cleanup follows the committed DB purge, under the same write lock used
    # by photo uploads. An upload reusing the same bytes cannot lose its file.
    with store.connect() as db:
        db.execute('BEGIN IMMEDIATE')
        for row in db.execute('SELECT id FROM pending_photo_deletions').fetchall():
            pid = row[0]
            if not db.execute('SELECT 1 FROM photos WHERE id=?', (pid,)).fetchone():
                try:
                    for suffix in ('.jpg', '.thumb.jpg'):
                        (store.media_dir/(pid+suffix)).unlink(missing_ok=True)
                except OSError:
                    continue  # Retry on the next startup/removal; access is already revoked.
            db.execute('DELETE FROM pending_photo_deletions WHERE id=?', (pid,))


def manage(store, actor, username, data, create=False, epoch=None, recovery=False, identity=None):
    """Serialize role/state updates and last-administrator checks in one transaction."""
    username = text_field(username, 'username', 100, True)
    if any(ord(c) < 32 or ord(c) == 127 for c in username):
        raise APIError(400, 'Username cannot contain control characters.')
    role = data.get('role')
    active = data.get('active')
    if role not in ('admin','editor') or not isinstance(active, bool):
        raise APIError(400, 'Choose Administrator or Editor and an active state.')
    reset = 'password' in data
    credentials = password_hash(data['password']) if reset else None
    if create and (not reset or not active):
        raise APIError(400, 'A new account needs a temporary password and must be active.')
    with store.connect() as db:
        db.execute('BEGIN IMMEDIATE')
        if not recovery:
            owner = account(store, actor, db)
            if not owner or not owner['active'] or not owner['is_admin'] or owner['must_change_password'] or (owner['session_epoch'] != epoch or identity is not None and owner['user_id'] != identity):
                raise APIError(403, 'Administrator access required. Sign in again if your account changed.')
        old = account(store, username, db)
        if create:
            if any(r[0].casefold() == username.casefold() for r in db.execute('SELECT username FROM users')):
                raise APIError(409, 'That username already exists.')
            db.execute('INSERT INTO users(username,salt,password_hash,must_change_password,user_id) VALUES (?,?,?,1,?)',
                       (username, *credentials, str(uuid.uuid4())))
        else:
            if not old:
                raise APIError(404, 'Account not found.')
            if type(data.get('version')) is not int or data['version'] != old['account_version']:
                raise APIError(409, 'This account changed. Reload the list before saving.')
            if old['active'] and old['is_admin'] and (not active or role != 'admin'):
                count = db.execute('SELECT COUNT(*) FROM users JOIN admin_users USING(username) WHERE active=1').fetchone()[0]
                if count <= 1:
                    raise APIError(409, 'Keep at least one active administrator. Promote another account first.')
            db.execute('UPDATE users SET active=?,session_epoch=session_epoch+1,account_version=account_version+1 WHERE username=?',
                       (int(active), username))
            if reset:
                db.execute('UPDATE users SET salt=?,password_hash=?,must_change_password=1 WHERE username=?', (*credentials, username))
        new_name = text_field(data.get('new_username',username), 'username',100,True)
        if any(ord(c)<32 or ord(c)==127 for c in new_name):raise APIError(400,'Username cannot contain control characters.')
        if new_name != username:
            if create:raise APIError(400,'Use username when creating an account.')
            rename_identity(db,old,new_name)
            event(db,actor,username,'rename-to:'+new_name)
            username=new_name
        if role == 'admin':
            db.execute('INSERT OR IGNORE INTO admin_users VALUES (?)', (username,))
        else:
            db.execute('DELETE FROM admin_users WHERE username=?', (username,))
        action = 'create:' + role if create else ('update:' + role + (':active' if active else ':inactive') + (':password-reset' if reset else ''))
        event(db, actor, username, action)
        return public(account(store, username, db))


def recover_password(store, username, password):
    """CLI recovery preserves role, reactivates the user, and revokes old sessions."""
    username = text_field(username, 'username', 100, True)
    credentials = password_hash(password)
    with store.connect() as db:
        db.execute('BEGIN IMMEDIATE')
        db.execute('''INSERT INTO users(username,salt,password_hash,user_id) VALUES (?,?,?,?)
                      ON CONFLICT(username) DO UPDATE SET salt=excluded.salt,password_hash=excluded.password_hash,
                      active=1,must_change_password=0,session_epoch=users.session_epoch+1,account_version=users.account_version+1''',
                   (username, *credentials,str(uuid.uuid4())))
        event(db, 'Command line', username, 'create-or-recover-password')


def throttle(h, key):
    attempts = [t for t in h.server.failed_logins.get(key, []) if t > time.time()-60]
    if len(attempts) >= 10:
        raise APIError(429, 'Too many attempts. Try again in a minute.')
    return attempts


def session_info(h, session=None):
    s = session if session is not None else h.session()
    return {'username':s['username'] if s else None, 'auth_mode':h.server.auth,
            'is_admin':bool(s and not s.get('must_change_password') and (h.server.auth=='demo' or h.user_is_admin(s['username']))),
            'must_change_password':bool(s and s.get('must_change_password'))}


def api(h, method, path):
    if path not in ('/api/account/password','/api/admin/users','/api/admin/users/delete-preview'):
        return False
    if h.server.auth != 'accounts':
        raise APIError(400, 'Account management requires accounts mode.')
    s = h.session()
    if not s:
        raise APIError(401, 'Sign in to manage your account.')
    store = h.server.store
    if path == '/api/account/password' and method == 'POST':
        data = h.body(16000)
        current = data.get('current_password')
        if not isinstance(current, str) or len(current) > 2000:
            raise APIError(400, 'Enter your current password.')
        if data.get('new_password') != data.get('confirm_password'):
            raise APIError(400, 'New passwords do not match.')
        credentials = password_hash(data.get('new_password'))
        key = ('password', h.client_address[0], s['username'])
        attempts = throttle(h, key)
        with store.connect() as db:
            db.execute('BEGIN IMMEDIATE')
            row = account(store, s['username'], db)
            if not row or not row['active'] or row['session_epoch'] != s['epoch']:
                raise APIError(401, 'Your account changed. Sign in again.')
            if not matches(row, current):
                h.server.failed_logins[key] = attempts + [time.time()]
                raise APIError(403, 'Current password is incorrect.')
            if matches(row, data['new_password']):
                raise APIError(400, 'Choose a password different from your current password.')
            db.execute('UPDATE users SET salt=?,password_hash=?,must_change_password=0,session_epoch=session_epoch+1,account_version=account_version+1 WHERE username=?',
                       (*credentials, s['username']))
            event(db, s['username'], s['username'], 'change-own-password')
        h.server.failed_logins.pop(key, None)
        fresh, cookie = h.issue_session(s['username'],s['epoch']+1)
        h.respond(200, session_info(h, fresh), cookie)
        return True
    h.actor()  # Blocks temporary-password sessions, including forced-change admins.
    if not h.user_is_admin(s['username']):
        raise APIError(403, 'Administrator access required.')
    if path == '/api/admin/users/delete-preview' and method == 'POST':
        data=h.body(16000)
        with store.connect() as db:
            row=deletion_target(db,store,s,data)
            count=db.execute("SELECT COUNT(*) FROM objects WHERE visibility='private' AND owner_id=?",(row['user_id'],)).fetchone()[0]
        h.respond(200,{'private_count':count});return True
    if path == '/api/admin/users' and method == 'DELETE':
        data=h.body(16000)
        result=remove_account(store,s,data)
        h.server.sessions={k:v for k,v in h.server.sessions.items() if v.get('user_id')!=result['user_id']}
        with h.server.import_lock:
            h.server.import_previews={k:v for k,v in h.server.import_previews.items() if v.get('actor')!=data['username']}
        h.respond(200,{'deleted':True,'private_count':result['private_count']});return True
    if path == '/api/admin/users' and method == 'GET':
        with store.connect() as db:
            names = [r[0] for r in db.execute('SELECT username FROM users ORDER BY lower(username),username')]
            users = [public(account(store, name, db)) for name in names]
        h.respond(200, {'users':users})
        return True
    if path == '/api/admin/users' and method in ('POST','PUT'):
        data = h.body(16000)
        result = manage(store, s['username'], data.get('username'), data, method=='POST', epoch=s['epoch'], identity=s.get('user_id'))
        if method=='PUT':
            h.server.sessions={k:v for k,v in h.server.sessions.items() if v['username']!=data.get('username')}
        h.respond(201 if method=='POST' else 200, {'user':result})
        return True
    raise APIError(405, 'Method not allowed.')
