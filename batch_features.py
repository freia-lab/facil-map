"""Atomic object batches, filtered exports, recoverable Trash, and layer trees."""
import json
from server import APIError,validate_object
from privacy import viewer,require_read,visible_objects,filtered_export

def check_parent(store,db,lid,payload):
 parent=payload.get('parent_id');seen={lid};layers={l['id']:l for l in store.list_layers(db=db)}
 while parent:
  if parent in seen:raise APIError(400,'A layer cannot contain itself or one of its ancestors.')
  seen.add(parent)
  if parent not in layers:raise APIError(400,'Choose an active parent layer.')
  parent=layers[parent].get('parent_id')

def resolved_layers(layers):
 by_id={l['id']:l for l in layers}
 def resolve(l,seen):
  parent=by_id.get(l.get('parent_id'))
  if not parent or parent['id'] in seen:return l
  parent=resolve(parent,seen|{l['id']});out=dict(l)
  for key in ('color','icon'):
   out['own_'+key]=l[key]
   if l.get('inherit_'+key):out[key]=parent[key]
  return out
 return [resolve(l,set()) for l in layers]

def batch(store,actor,items,action):
 if action not in ('delete','restore'):raise APIError(400,'Choose delete or restore.')
 if not isinstance(items,list) or not 1<=len(items)<=5000:raise APIError(400,'Select 1–5,000 objects.')
 if any(not isinstance(x,dict) or not isinstance(x.get('id'),str) or type(x.get('version')) is not int for x in items):raise APIError(400,'Select current object versions.')
 if len({x['id'] for x in items})!=len(items):raise APIError(400,'Select each object once.')
 with store.connect() as db:
  db.execute('BEGIN IMMEDIATE');layers=store.list_layers(db=db);all_layers=store.list_layers(True,db);records=[]
  for item in items:
   o=require_read(store.get(item['id'],db),actor)
   if o['version']!=item['version'] or o['deleted']!=(action=='restore'):raise APIError(409,'A selected object changed. Reload and review your selection. No records were changed.')
   records.append(o)
  result=[]
  for o in records:
   payload=dict(o)
   if action=='restore':
    active={l['id'] for l in layers};archived={l['id']:l for l in all_layers};seen=set();dest=o['category']
    while dest not in active and dest not in seen:
     seen.add(dest);dest=archived.get(dest,{}).get('replacement_id')
    if dest not in active:raise APIError(409,'Choose a replacement layer before restoring this record.')
    payload['category']=dest
   payload=validate_object(payload,all_layers if action=='delete' else layers)
   result.append(store.write(db,o['id'],payload,actor,action,o['version']+1,action=='delete'))
 return result

def api(h,method,path):
 store=h.server.store;who=viewer(h)
 if path=='/api/trash-users' and method=='GET':
  users=set()
  with store.connect() as db:
   if who:users.update(r[0] for r in db.execute('SELECT username FROM users'))
   visible={o['id'] for o in visible_objects(store,who,True) if o['deleted']}
   users.update(r['changed_by'] for r in db.execute("SELECT object_id,changed_by FROM revisions WHERE action='delete'") if r['object_id'] in visible)
  h.respond(200,{'users':sorted(users,key=lambda n:(n.casefold(),n))});return True
 if path=='/api/trash' and method=='GET':
  records=[o for o in visible_objects(store,who,True) if o['deleted']]
  with store.connect() as db:
   for o in records:
    row=db.execute("SELECT changed_at,changed_by FROM revisions WHERE object_id=? AND action='delete' ORDER BY version DESC LIMIT 1",(o['id'],)).fetchone()
    if row:o.update(deleted_at=row[0],deleted_by=row[1])
  h.respond(200,{'objects':sorted(records,key=lambda o:o.get('deleted_at',o['updated_at']),reverse=True)});return True
 if path=='/api/object-batch' and method=='POST':
  actor=h.actor();body=h.body(1_000_000)
  # A display name in demo mode must never impersonate a private owner.
  for item in body.get('objects',[]) if isinstance(body.get('objects'),list) else []:
   if isinstance(item,dict) and isinstance(item.get('id'),str):require_read(store.get(item['id']),who)
  h.respond(200,{'objects':batch(store,actor,body.get('objects'),body.get('action'))});return True
 if path in ('/api/export-selected','/api/export-selected.csv') and method=='POST':
  body=h.body(1_000_000);ids=body.get('ids')
  if not isinstance(ids,list) or not ids or len(ids)>5000 or any(not isinstance(i,str) for i in ids):raise APIError(400,'Select objects to export.')
  data=filtered_export(store,who);by_id={o['id']:o for o in data['objects'] if not o['deleted']}
  if any(i not in by_id for i in ids):raise APIError(404,'One or more objects are unavailable. Reload your selection.')
  ids=set(ids);data['objects']=[o for o in data['objects'] if o['id'] in ids];data['revisions']=[r for r in data['revisions'] if r['object_id'] in ids]
  photos={p['id'] for o in data['objects']+[r['payload'] for r in data['revisions']] for p in o.get('photos',[])}
  data['photos']=[p for p in data['photos'] if p['id'] in photos];data['import_batches']=[]
  if path.endswith('.csv'):
   from csv_io import export_csv
   from integrations import text_response
   text_response(h,export_csv(store,data['objects']),'text/csv','freia-selected.csv')
  else:h.respond(200,data)
  return True
 return False

def layer_path(lid,layers):
 by_id={l['id']:l for l in layers};names=[];seen=set()
 while lid and lid in by_id and lid not in seen:
  seen.add(lid);l=by_id[lid];names.insert(0,l['name']);lid=l.get('parent_id')
 return ' / '.join(names)
