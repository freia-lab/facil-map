"""Batch consistency, hierarchy safety, CSV paths and HTTP privacy."""
import json,sys,tempfile,threading,http.client,unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from server import Store,AppServer,APIError
from batch_features import batch,layer_path
from csv_io import export_csv,preview_csv
class BatchTests(unittest.TestCase):
 def setUp(self):
  self.tmp=tempfile.TemporaryDirectory();self.store=Store(Path(self.tmp.name)/'map.sqlite3');self.a,self.b=self.store.list_objects()[:2]
 def tearDown(self):self.tmp.cleanup()
 def items(self,*objects):return [{'id':o['id'],'version':o['version']} for o in objects]
 def layer(self,name,**data):return self.store.mutate_layer('A','create',data={'name':name,'color':'#123456','symbol':'X','aliases':[],**data})['layer']
 def test_atomic_delete_restore_and_stale_batch(self):
  items=self.items(self.a,self.b);items[1]['version']=999
  with self.assertRaises(APIError):batch(self.store,'A',items,'delete')
  self.assertFalse(self.store.get(self.a['id'])['deleted'])
  deleted=batch(self.store,'A',self.items(self.a,self.b),'delete');self.assertTrue(all(o['deleted'] for o in deleted))
  restored=batch(self.store,'A',self.items(*deleted),'restore');self.assertTrue(all(not o['deleted'] for o in restored));self.assertEqual(restored[0]['geometry'],self.a['geometry'])
 def test_private_batch_no_cross_owner_access(self):
  self.store.create_user('owner','testing password');o=self.store.mutate('owner','create',data={**self.a,'external_id':'private','visibility':'private'})
  with self.assertRaises(APIError) as e:batch(self.store,'other',self.items(self.b,o),'delete')
  self.assertEqual(e.exception.status,404);self.assertFalse(self.store.get(self.b['id'])['deleted'])
 def test_tree_cycles_inheritance_and_paths(self):
  p=self.layer('Parent');c=self.layer('Child',parent_id=p['id'],inherit_color=True,inherit_icon=True)
  resolved=next(l for l in self.store.list_layers() if l['id']==c['id']);self.assertEqual(resolved['color'],p['color']);self.assertEqual(layer_path(c['id'],self.store.list_layers()),'Parent / Child')
  with self.assertRaises(APIError):self.store.mutate_layer('A','update',p['id'],data={**p,'parent_id':c['id']},version=p['version'])
  with self.assertRaises(APIError):self.store.mutate_layer('A','delete',p['id'],version=p['version'],replacement=c['id'])
  changed=self.store.mutate('A','update',self.a['id'],data={**self.a,'category':c['id']},version=self.a['version']);csv=export_csv(self.store,[changed]);self.assertIn('Parent / Child',csv);self.assertEqual(preview_csv(self.store,csv)['summary']['unchanged'],1)
 def test_parent_deletion_reparents_and_restore_follows_successor(self):
  p=self.layer('Parent');c=self.layer('Child',parent_id=p['id']);dest=self.layer('Destination');o=self.store.mutate('A','update',self.a['id'],data={**self.a,'category':p['id']},version=1)
  deleted=batch(self.store,'A',self.items(o),'delete')[0];self.store.mutate_layer('A','delete',p['id'],version=1,replacement=dest['id']);self.assertEqual(self.store.get_layer(c['id'])['parent_id'],dest['id']);latest=self.store.get(o['id']);restored=batch(self.store,'A',self.items(latest),'restore')[0];self.assertEqual(restored['category'],dest['id'])
 def test_http_selected_export_and_trash_privacy(self):
  self.store.create_user('Alpha','testing password');self.store.create_user('Zeta','testing password');self.store.create_user('owner','testing password');secret=self.store.mutate('owner','create',data={**self.a,'title':'Secret','external_id':'secret','visibility':'private'});deleted=batch(self.store,'owner',self.items(secret),'delete')[0]
  server=AppServer(('127.0.0.1',0),self.store,auth='accounts');thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
  def req(method,path,data=None,cookie=None):
   c=http.client.HTTPConnection(*server.server_address);heads={'Content-Type':'application/json'}
   if cookie:heads['Cookie']=cookie
   c.request(method,path,json.dumps(data) if data is not None else None,heads);r=c.getresponse();raw=r.read();status=r.status;cookie=r.getheader('Set-Cookie');c.close();return status,json.loads(raw),cookie
  try:
   self.assertEqual(req('GET','/api/trash')[1]['objects'],[])
   self.assertEqual(req('GET','/api/trash-users')[1]['users'],[])
   status,data,cookie=req('POST','/api/session',{'username':'owner','password':'testing password'});cookie=cookie.split(';')[0]
   self.assertEqual(req('GET','/api/trash-users',cookie=cookie)[1]['users'],['Alpha','owner','Zeta'])
   self.assertEqual(req('GET','/api/trash',cookie=cookie)[1]['objects'][0]['id'],secret['id'])
   out=req('POST','/api/export-selected',{'ids':[self.a['id']]})[1];self.assertEqual([o['id'] for o in out['objects']],[self.a['id']]);self.assertTrue(all(r['object_id']==self.a['id'] for r in out['revisions']))
   self.assertEqual(req('POST','/api/export-selected',{'ids':[secret['id']]})[0],404)
   server.auth='demo';cookie=req('POST','/api/session',{'username':'owner'})[2].split(';')[0]
   self.assertEqual(req('POST','/api/object-batch',{'action':'restore','objects':self.items(deleted)},cookie)[0],404)
  finally:server.shutdown();server.server_close();thread.join()
