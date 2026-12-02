import http.client,json,threading,tempfile,unittest,sys,sqlite3,gzip
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from server import Store,AppServer,APIError
from backup_support import make_backup,restore_backup
class PilotTests(unittest.TestCase):
 def setUp(self):
  self.tmp=tempfile.TemporaryDirectory();self.path=Path(self.tmp.name)/'data/map.sqlite3';self.store=Store(self.path);self.server=AppServer(('127.0.0.1',0),self.store);self.thread=threading.Thread(target=self.server.serve_forever,daemon=True);self.thread.start();self.cookie=None
 def tearDown(self):self.server.shutdown();self.server.server_close();self.thread.join();self.tmp.cleanup()
 def req(self,method,url,body=None,raw=False):
  conn=http.client.HTTPConnection('127.0.0.1',self.server.server_port,timeout=10);headers={}
  if self.cookie:headers['Cookie']=self.cookie
  if body is not None:headers['Content-Type']='application/octet-stream' if raw else 'application/json'
  conn.request(method,url,body if raw else json.dumps(body) if body is not None else None,headers);r=conn.getresponse();data=r.read();h=dict(r.getheaders());status=r.status;conn.close()
  return status,(data if 'application/json' not in h.get('Content-Type','') else json.loads(data)),h
 def login(self):
  status,_,headers=self.req('POST','/api/session',{'username':'Test'});self.assertEqual(status,200);self.cookie=headers['Set-Cookie']
 def test_document_replacement_history_and_backup(self):
  self.assertEqual(self.req('POST','/api/documents?name=manual.pdf',b'%PDF-1.4\nfirst',True)[0],401);self.login()
  status,first,_=self.req('POST','/api/documents?name=manual.pdf',b'%PDF-1.4\nfirst',True);self.assertEqual(status,201)
  obj=self.store.list_objects()[0];o=self.store.mutate('Test','update',obj['id'],version=obj['version'],data={**obj,'documents':[{'id':first['id'],'name':'manual.pdf','label':'Manual'}]})
  _,second,_=self.req('POST','/api/documents?name=updated.pdf',b'%PDF-1.4\nsecond',True)
  changed=self.store.mutate('Test','update',o['id'],version=o['version'],data={**o,'documents':[{'id':second['id'],'name':'updated.pdf','label':'Manual'}]})
  status,content,headers=self.req('GET','/api/documents/'+first['id']+'?name=manual.pdf');self.assertEqual(status,200);self.assertEqual(content,b'%PDF-1.4\nfirst');self.assertIn('attachment',headers['Content-Disposition'])
  snapshot=Path(self.tmp.name)/'backup/snapshot.sqlite3';make_backup(self.path,snapshot);target=Path(self.tmp.name)/'restore/map.sqlite3';restore_backup(snapshot,target);restored=Store(target);old=restored.mutate('Test','restore',o['id'],version=changed['version'],restore_version=o['version']);self.assertEqual(old['documents'][0]['id'],first['id'])
  with restored.connect() as db:self.assertEqual(db.execute('SELECT data FROM documents WHERE id=?',(first['id'],)).fetchone()[0],b'%PDF-1.4\nfirst')
 def test_invalid_documents_and_weighted_default_plans(self):
  self.login()
  for name,raw in [('bad.pdf',b'wrong'),('bad.html',b'<html>'),('bad.docx',b'notzip'),('bad.txt',b'\0')]:self.assertGreaterEqual(self.req('POST','/api/documents?name='+name,raw,True)[0],400)
  for level in ['ground','upper']:
   status,raw,_=self.req('GET','/assets/'+level+'.svg?weight=thin');self.assertEqual(status,200);self.assertIn(b'0.26',raw)
  self.assertEqual(self.req('GET','/assets/plan.svg')[0],404)
 def test_legacy_defaults_upgrade_preserves_uploaded(self):
  with self.store.connect() as db:
   row=db.execute('SELECT payload FROM map_settings WHERE version=1').fetchone();data=json.loads(row[0]);data['floors'][0]['plan_url']='/assets/plan.svg';data['floors'][1]['plan_url']='/api/plan-assets/'+'f'*64;db.execute('UPDATE map_settings SET payload=? WHERE version=1',(json.dumps(data),))
  with self.store.connect() as db:db.execute('DROP TABLE documents')
  s=Store(self.path);self.assertTrue(self.path.with_name('map.pre-v0.6.sqlite3').exists())
  with s.connect() as db:d=json.loads(db.execute('SELECT payload FROM map_settings WHERE version=1').fetchone()[0])
  self.assertEqual(d['floors'][0]['plan_url'],'/assets/ground.svg');self.assertTrue(d['floors'][1]['plan_url'].startswith('/api/plan-assets/'))
