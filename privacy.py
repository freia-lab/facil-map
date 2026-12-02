"""Object ownership, irreversible publication, and attachment access control."""
import hashlib
import json
import re
import sqlite3
from urllib.parse import parse_qs, urlsplit
from server import APIError, validate_object


def initialize(store, existing=False):
    with store.connect() as db:
        columns={r['name'] for r in db.execute('PRAGMA table_info(objects)')}
        if 'visibility' in columns:return
        if existing:
            target=store.path.with_name(store.path.stem+'.pre-v0.9.sqlite3')
            if not target.exists():
                with sqlite3.connect(target) as backup:db.backup(backup)
        db.execute('BEGIN IMMEDIATE')
        db.execute("ALTER TABLE objects ADD COLUMN visibility TEXT NOT NULL DEFAULT 'shared'")
        db.execute('ALTER TABLE objects ADD COLUMN owner TEXT')
        db.execute('CREATE INDEX IF NOT EXISTS objects_owner_visibility ON objects(owner,visibility)')
        db.execute('CREATE TABLE IF NOT EXISTS asset_grants(kind TEXT,id TEXT,username TEXT,PRIMARY KEY(kind,id,username))')
        db.execute('CREATE TABLE IF NOT EXISTS public_assets(kind TEXT,id TEXT,PRIMARY KEY(kind,id))')
        # Pre-upgrade assets were publicly readable, including unreferenced uploads.
        for kind,table in [('photo','photos'),('document','documents')]:
            db.execute('INSERT OR IGNORE INTO public_assets SELECT ?,id FROM '+table,(kind,))


def readable(obj, viewer):
    return obj.get('visibility','shared')=='shared' or bool(viewer and obj.get('owner')==viewer)


def require_read(obj, viewer):
    if not readable(obj,viewer):raise APIError(404,'Object not found.')
    return obj


def viewer(h):
    session=h.session()
    return session['username'] if session and h.server.auth=='accounts' else None


def visible_objects(store, actor, deleted=False):
    return [o for o in store.list_objects(deleted) if readable(o,actor)]


def grant_asset(store, kind, pid, actor, public=False, db=None):
    if db is None:
        with store.connect() as conn:return grant_asset(store,kind,pid,actor,public,conn)
    db.execute('INSERT OR IGNORE INTO asset_grants VALUES (?,?,?)',(kind,pid,actor))
    if public:db.execute('INSERT OR IGNORE INTO public_assets VALUES (?,?)',(kind,pid))


def asset_allowed(db, kind, pid, actor):
    if db.execute('SELECT 1 FROM public_assets WHERE kind=? AND id=?',(kind,pid)).fetchone():return True
    return bool(actor and db.execute('SELECT 1 FROM asset_grants WHERE kind=? AND id=? AND username=?',(kind,pid,actor)).fetchone())


def require_asset(h, kind, pid):
    with h.server.store.connect() as db:
        if not asset_allowed(db,kind,pid,viewer(h)):raise APIError(404,'Attachment not found.')


def prepare_write(db, oid, payload, actor, action):
    old=db.execute('SELECT visibility,owner FROM objects WHERE id=?',(oid,)).fetchone()
    vis=payload.get('visibility','shared')
    owner=old['owner'] if old else actor
    if old:
        if old['visibility']=='private' and owner!=actor and action!='move-layer':raise APIError(404,'Object not found.')
        if old['visibility']=='shared' and vis!='shared':raise APIError(409,'Published objects cannot be made private.')
        if old['visibility']=='private' and vis=='shared' and action!='publish':raise APIError(409,'Use My private objects to publish this object.')
    elif vis=='private':
        row=db.execute('SELECT active,must_change_password FROM users WHERE username=?',(actor,)).fetchone()
        if not row or not row['active'] or row['must_change_password']:raise APIError(403,'Private objects require an authenticated account.')
    payload.update(visibility=vis,owner=owner)
    reader=owner if action=='move-layer' and vis=='private' else actor
    for kind,key in [('photo','photos'),('document','documents')]:
        for item in payload.get(key,[]):
            if not asset_allowed(db,kind,item['id'],reader):raise APIError(400,'An attachment is unavailable to your account. Upload it again.')
            if vis=='shared':db.execute('INSERT OR IGNORE INTO public_assets VALUES (?,?)',(kind,item['id']))
    return payload


def publish(store, actor, items):
    if not isinstance(items,list) or not 1<=len(items)<=5000:raise APIError(400,'Select 1–5,000 private objects.')
    if any(not isinstance(x,dict) or not isinstance(x.get('id'),str) or type(x.get('version')) is not int for x in items):raise APIError(400,'Select objects with their current versions.')
    if len({x['id'] for x in items})!=len(items):raise APIError(400,'Select each object once.')
    with store.connect() as db:
        db.execute('BEGIN IMMEDIATE');records=[];layers=store.list_layers(db=db)
        for item in items:
            o=require_read(store.get(item['id'],db),actor)
            if o.get('owner')!=actor or o.get('visibility')!='private' or o['deleted']:raise APIError(409,'Only your active private objects can be published. Reload the list.')
            if o['version']!=item['version']:raise APIError(409,'A selected object changed. Reload and review the list before publishing.')
            records.append(o)
        result=[]
        for o in records:
            payload=validate_object({**o,'visibility':'shared'},layers)
            result.append(store.write(db,o['id'],payload,actor,'publish',o['version']+1,False))
    return result


def filtered_export(store, actor):
    data=store.export();data['objects']=[o for o in data['objects'] if readable(o,actor)]
    ids={o['id'] for o in data['objects']}
    data['revisions']=[r for r in data['revisions'] if r['object_id'] in ids and readable(r['payload'],actor)]
    photo_ids={p['id'] for o in data['objects']+[r['payload'] for r in data['revisions']] for p in o.get('photos',[])}
    data['photos']=[{k:v for k,v in p.items() if k not in ('created_at','created_by') or p.get('created_by')==actor} for p in data['photos'] if p['id'] in photo_ids]
    # Batch filenames can contain private work descriptions; include only the viewer's batches.
    data['import_batches']=[b for b in data['import_batches'] if actor and b['actor']==actor]
    data['schema_version']=5
    return data


def api(h, method, path):
    store=h.server.store;actor=viewer(h)
    if method=='GET' and path=='/api/objects':
        records=visible_objects(store,actor,True)
        with store.connect() as db:layers=db.execute('SELECT COALESCE(MAX(seq),0) FROM layer_revisions').fetchone()[0]
        token=hashlib.sha256(json.dumps([actor,layers,sorted((o['id'],o['version'],o['deleted']) for o in records)]).encode()).hexdigest()
        since=parse_qs(urlsplit(h.path).query).get('since',[None])[0]
        h.respond(200,{'unchanged':True,'token':token} if since==token else {'objects':[o for o in records if not o['deleted']],'token':token});return True
    if method=='GET' and path=='/api/private-objects':
        if not actor:raise APIError(401,'Sign in with an account to view private objects.')
        h.respond(200,{'objects':[o for o in visible_objects(store,actor) if o.get('visibility')=='private']});return True
    if method=='POST' and path=='/api/publish':
        h.actor()
        if not actor:raise APIError(403,'Publication of private objects requires accounts mode.')
        body=h.body(1_000_000);h.respond(200,{'objects':publish(store,actor,body.get('objects'))});return True
    if method=='GET' and path=='/api/export':h.respond(200,filtered_export(store,actor));return True
    if method=='GET' and path=='/api/export.csv':
        from csv_io import export_csv
        from integrations import text_response
        text_response(h,export_csv(store,visible_objects(store,actor)),'text/csv','freia-objects.csv');return True
    if method=='GET' and path=='/api/activity':
        current={o['id']:o for o in visible_objects(store,actor,True)}
        with store.connect() as db:rows=db.execute('SELECT * FROM revisions ORDER BY seq DESC').fetchall()
        activity=[]
        for r in rows:
            if r['object_id'] not in current or not readable(json.loads(r['payload']),actor):continue
            activity.append({'object_id':r['object_id'],'version':r['version'],'action':r['action'],'title':current[r['object_id']]['title'],'changed_at':r['changed_at'],'changed_by':r['changed_by']})
            if len(activity)>=200:break
        h.respond(200,{'activity':activity});return True
    if method=='GET' and path=='/api/layers':
        records=visible_objects(store,actor,True)
        h.respond(200,{'layers':[{**l,'object_count':sum(o['category']==l['id'] and not o['deleted'] for o in records),'deleted_object_count':sum(o['category']==l['id'] and o['deleted'] for o in records)} for l in store.list_layers(True)]});return True
    match=re.fullmatch('/api/objects/([^/]+)(/history)?',path)
    if match and method=='GET':
        oid=match[1];o=require_read(store.get(oid),actor)
        h.respond(200,{'revisions':[r for r in store.history(oid) if readable(r['payload'],actor)]} if match[2] else o);return True
    mutation=re.fullmatch('/api/objects/([^/]+)(/restore)?',path)
    if mutation and method in ('PUT','DELETE','POST'):
        require_read(store.get(mutation[1]),actor)
    if path=='/api/objects' and method=='POST':
        user=h.actor();body=h.body()
        if body.get('visibility')=='private' and not actor:raise APIError(403,'Private objects require accounts mode.')
        h.respond(201,store.mutate(user,'create',data=body));return True
    return False
