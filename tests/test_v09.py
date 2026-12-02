"""Private-object isolation, irreversible batch publication, assets and migration."""
import csv,http.client,io,json,sqlite3,tempfile,threading,unittest
from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from server import Store,AppServer,APIError
from privacy import publish,filtered_export,visible_objects,grant_asset
from csv_io import preview_csv,apply_preview,export_csv
from photos import upload_photo
from backup_support import make_backup,restore_backup
from PIL import Image

class PrivateTests(unittest.TestCase):
 def setUp(self):
  self.tmp=tempfile.TemporaryDirectory();self.path=Path(self.tmp.name)/'data/map.sqlite3';self.store=Store(self.path)
  for name in ('owner','other','admin'):self.store.create_user(name,'private test password')
  with self.store.connect() as db:db.execute('INSERT INTO admin_users VALUES (?)',('admin',))
  self.server=AppServer(('127.0.0.1',0),self.store,auth='accounts');self.thread=threading.Thread(target=self.server.serve_forever,daemon=True);self.thread.start()
  self.cookies={name:self.req('POST','/api/session',{'username':name,'password':'private test password'})[2]['Set-Cookie'].split(';')[0] for name in ('owner','other','admin')}
  self.base=next(o for o in self.store.list_objects() if o['category']=='air')
 def tearDown(self):self.server.shutdown();self.server.server_close();self.thread.join();self.tmp.cleanup()
 def req(self,method,path,data=None,user=None,mime='application/json'):
  conn=http.client.HTTPConnection(*self.server.server_address,timeout=10);headers={'Content-Type':mime}
  if user:headers['Cookie']=self.cookies[user]
  body=data if isinstance(data,bytes) else json.dumps(data).encode() if data is not None else None
  conn.request(method,path,body,headers);r=conn.getresponse();raw=r.read();heads=dict(r.getheaders());status=r.status;conn.close()
  return status,json.loads(raw) if heads.get('Content-Type','').startswith('application/json') else raw,heads
 def create(self,ext='SECRET',**kw):return self.store.mutate('owner','create',data={**self.base,'external_id':ext,'title':'Secret draft '+ext,'visibility':'private',**kw})
 def photo(self):
  out=io.BytesIO();Image.new('RGB',(40,30),'orange').save(out,'PNG');return upload_photo(self.store,out.getvalue(),'owner')
 def test_reads_writes_history_and_admin_have_no_bypass(self):
  obj=self.create()
  for user in (None,'other','admin'):
   for suffix in ('','/history'):
    status,body,_=self.req('GET','/api/objects/'+obj['id']+suffix,user=user);self.assertEqual(status,404);self.assertNotIn('Secret',json.dumps(body))
   for method,suffix in [('PUT',''),('DELETE',''),('POST','/restore')]:
    status,body,_=self.req(method,'/api/objects/'+obj['id']+suffix,{**obj,'version':999,'restore_version':1},user);self.assertEqual(status,404);self.assertNotIn('current',body)
   self.assertNotIn(obj['id'],[o['id'] for o in self.req('GET','/api/objects',user=user)[1]['objects']])
  self.assertEqual(self.req('GET','/api/objects/'+obj['id'],user='owner')[0],200)
  self.assertEqual(len(self.req('GET','/api/private-objects',user='owner')[1]['objects']),1)
  self.assertEqual(self.req('GET','/api/private-objects')[0],401)
 def test_counts_activity_tokens_exports_hide_changes(self):
  before=self.req('GET','/api/objects',user='other')[1]['token'];count=self.req('GET','/api/layers',user='other')[1]
  o=self.create();self.store.mutate('owner','update',o['id'],data={**o,'description':'Private notes'},version=o['version'])
  self.assertTrue(self.req('GET','/api/objects?since='+before,user='other')[1]['unchanged'])
  self.assertEqual(self.req('GET','/api/layers',user='other')[1],count)
  for user in (None,'other','admin'):
   for path in ('/api/activity','/api/export','/api/export.csv'):
    data=self.req('GET',path,user=user)[1];self.assertNotIn('Secret draft',data.decode() if isinstance(data,bytes) else json.dumps(data))
  self.assertIn('Secret draft',json.dumps(self.req('GET','/api/export',user='owner')[1]))
 def test_publication_is_atomic_and_version_checked(self):
  a=self.create('A');b=self.create('B');latest=self.store.mutate('owner','update',b['id'],data={**b,'title':'Updated B'},version=1)
  items=[{'id':o['id'],'version':o['version']} for o in (a,b)]
  self.assertEqual(self.req('POST','/api/publish',{'objects':items},'owner')[0],409)
  self.assertEqual(self.store.get(a['id'])['visibility'],'private')
  self.assertEqual(self.req('POST','/api/publish',{'objects':[{'id':a['id'],'version':1}]},'admin')[0],404)
  items[1]['version']=latest['version'];status,data,_=self.req('POST','/api/publish',{'objects':items},'owner');self.assertEqual(status,200)
  for obj in data['objects']:self.assertEqual(obj['visibility'],'shared');self.assertEqual(obj['owner'],'owner')
  self.assertEqual({o['id'] for o in data['objects']},{a['id'],b['id']})
  self.assertEqual(self.req('POST','/api/publish',{'objects':items},'owner')[0],409)
 def test_publication_history_and_restore_never_reprivatise(self):
  a=self.create();a=self.store.mutate('owner','update',a['id'],data={**a,'title':'Private revision two'},version=1)
  a=publish(self.store,'owner',[{'id':a['id'],'version':2}])[0]
  for user in (None,'other','admin'):
   self.assertEqual([r['action'] for r in self.req('GET','/api/objects/'+a['id']+'/history',user=user)[1]['revisions']],['publish'])
   self.assertNotIn('Private revision two',json.dumps([r for r in self.req('GET','/api/export',user=user)[1]['revisions'] if r['object_id']==a['id'] and r['version']<3]))
  self.assertEqual(len(self.req('GET','/api/objects/'+a['id']+'/history',user='owner')[1]['revisions']),3)
  self.assertEqual(self.req('PUT','/api/objects/'+a['id'],{**a,'visibility':'private'},'owner')[0],409)
  self.assertEqual(self.req('POST','/api/objects/'+a['id']+'/restore',{'version':3,'restore_version':1},'other')[0],404)
  status,restored,_=self.req('POST','/api/objects/'+a['id']+'/restore',{'version':3,'restore_version':1},'owner');self.assertEqual(status,200);self.assertEqual(restored['visibility'],'shared')
 def test_private_assets_denied_as_binary_thumbnail_and_forged_refs(self):
  p=self.photo();status,d,_=self.req('POST','/api/documents?name=secret.txt',b'Private attachment','owner','text/plain');self.assertEqual(status,201)
  a=self.create(photos=[{'id':p['id'],'caption':'Secret photo'}],documents=[d])
  urls=[p['url'],p['thumbnail_url'],'/api/documents/'+d['id']]
  for url in urls:
   for user in (None,'other','admin'):self.assertEqual(self.req('GET',url,user=user)[0],404)
   self.assertEqual(self.req('GET',url,user='owner')[0],200);self.assertIn('no-store',self.req('GET',url,user='owner')[2]['Cache-Control'])
  for key,ref in [('photos',{'id':p['id'],'caption':''}),('documents',d)]:
   status,_,_=self.req('POST','/api/objects',{**self.base,'external_id':'FORGED-'+key,key:[ref]},'other');self.assertEqual(status,400)
  publish(self.store,'owner',[{'id':a['id'],'version':1}])
  for url in urls:self.assertEqual(self.req('GET',url)[0],200)
 def test_private_removed_attachment_stays_private_on_publication(self):
  p=self.photo();a=self.create(photos=[{'id':p['id'],'caption':''}]);a=self.store.mutate('owner','update',a['id'],data={**a,'photos':[],'main_photo':None},version=1)
  publish(self.store,'owner',[{'id':a['id'],'version':2}]);self.assertEqual(self.req('GET',p['url'])[0],404)
  self.assertEqual(self.req('GET',p['url'],user='owner')[0],200)
 def test_import_scope_preservation_and_batch_filename(self):
  a=self.create();csvtext=export_csv(self.store,[a]);p=preview_csv(self.store,csvtext,actor='owner');self.assertFalse(p['errors']);self.assertEqual(p['summary']['unchanged'],1)
  hidden=preview_csv(self.store,csvtext,actor='other');self.assertTrue(hidden['errors']);self.assertNotIn('Secret draft',json.dumps(hidden['errors']))
  new=csvtext.replace('SECRET','IMPORTED');p=preview_csv(self.store,new,actor='owner');self.assertFalse(p['errors']);apply_preview(self.store,p,'owner','private-project-name.csv')
  self.assertEqual(next(o for o in self.store.list_objects() if o['external_id']=='IMPORTED')['visibility'],'private')
  self.assertFalse(filtered_export(self.store,'other')['import_batches'])
  self.assertTrue(preview_csv(self.store,new)['errors'])
  shared=publish(self.store,'owner',[{'id':a['id'],'version':1}])[0]
  self.assertTrue(preview_csv(self.store,export_csv(self.store,[{**shared,'visibility':'private'}]),actor='owner')['errors'])
  self.assertTrue(preview_csv(self.store,export_csv(self.store,[{**next(o for o in self.store.list_objects() if o['external_id']=='IMPORTED'),'visibility':'shared'}]),actor='owner')['errors'])
 def test_layer_removal_keeps_private_ownership_without_count_leak(self):
  layer=self.store.mutate_layer('owner','create',data={'name':'Work','color':'#123456','symbol':'W','aliases':[]})['layer'];a=self.create(category=layer['id'])
  result=self.store.mutate_layer('other','delete',layer['id'],version=layer['version']);self.assertEqual(result['moved_objects'],0)
  obj=self.store.get(a['id']);self.assertEqual(obj['owner'],'owner');self.assertEqual(obj['visibility'],'private');self.assertNotEqual(obj['category'],layer['id'])
  self.assertEqual(self.req('GET','/api/objects/'+a['id'],user='other')[0],404)
 def test_demo_name_cannot_impersonate_private_owner(self):
  a=self.create();self.server.auth='demo';cookie=self.req('POST','/api/session',{'username':'owner'})[2]['Set-Cookie'].split(';')[0];self.cookies['demo']=cookie
  self.assertNotIn(a['id'],[o['id'] for o in self.req('GET','/api/objects',user='demo')[1]['objects']])
  self.assertEqual(self.req('PUT','/api/objects/'+a['id'],a,'demo')[0],404)
  self.assertEqual(self.req('POST','/api/objects',{**a,'external_id':'NEW'},'demo')[0],403)
  self.assertEqual(self.req('POST','/api/publish',{'objects':[{'id':a['id'],'version':1}]},'demo')[0],403)
 def test_owner_forgery_and_invalid_visibility(self):
  status,a,_=self.req('POST','/api/objects',{**self.base,'external_id':'OWN','visibility':'private','owner':'other'},'owner');self.assertEqual(status,201);self.assertEqual(a['owner'],'owner')
  self.assertEqual(self.req('POST','/api/objects',{**self.base,'visibility':'unknown'},'owner')[0],400)
 def test_backup_and_idempotent_migration_preserve_access(self):
  a=self.create();p=self.photo();a=self.store.mutate('owner','update',a['id'],data={**a,'photos':[{'id':p['id'],'caption':''}]},version=1)
  root=Path(self.tmp.name)/'backups';make_backup(self.path,root/'one.sqlite3');target=Path(self.tmp.name)/'restored/data/map.sqlite3';restore_backup(root/'one.sqlite3',target);restored=Store(target)
  self.assertEqual(restored.get(a['id'])['owner'],'owner');self.assertNotIn(a['id'],[o['id'] for o in visible_objects(restored,'other')])
  self.assertEqual(restored.get(a['id'])['visibility'],'private')
  self.assertFalse(self.path.with_name('map.pre-v0.9.sqlite3').exists(),'fresh databases need no migration snapshot')
  Store(self.path);self.assertFalse(self.path.with_name('map.pre-v0.9.sqlite3').exists(),'normal restart is idempotent')
 def test_legacy_upgrade_retains_shared_records_and_assets(self):
  p=self.photo()
  with self.store.connect() as db:
   db.execute('DROP INDEX objects_owner_visibility');db.execute('ALTER TABLE objects DROP COLUMN visibility');db.execute('ALTER TABLE objects DROP COLUMN owner');db.execute('DROP TABLE asset_grants');db.execute('DROP TABLE public_assets')
  upgraded=Store(self.path);self.assertTrue(self.path.with_name('map.pre-v0.9.sqlite3').exists());self.assertTrue(all(o['visibility']=='shared' for o in upgraded.list_objects()))
  self.assertEqual(self.req('GET',p['url'])[0],200,'previously public legacy uploads remain public')
