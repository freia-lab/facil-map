import tempfile,unittest
from pathlib import Path
from server import Store,validate_object,APIError,WORKSPACE_BOUNDS
from csv_io import export_csv,preview_csv,apply_preview
from version_features import edit_batch
class Features12(unittest.TestCase):
 def setUp(self):
  self.temp=tempfile.TemporaryDirectory();self.s=Store(Path(self.temp.name)/'db.sqlite3');self.base=self.s.list_objects()[0]
 def tearDown(self):self.temp.cleanup()
 def create(self,**patch):return self.s.mutate('Author','create',data={**self.base,'external_id':'',**patch})
 def test_permission_is_independent_bool_and_retained_for_old_clients(self):
  o=self.create(status='working',permission_required=True)
  self.assertTrue(o['permission_required']);self.assertEqual(o['status'],'working')
  patch={**o,'title':'Legacy client edit'};del patch['permission_required']
  saved=self.s.mutate('Author','update',o['id'],data=patch,version=o['version']);self.assertTrue(saved['permission_required'])
  for v in ('true',1,None):
   with self.assertRaises(APIError):validate_object({**o,'permission_required':v})
 def test_permission_roundtrip_and_old_csv_preserves_flag(self):
  o=self.create(permission_required=True);text=export_csv(self.s,[o]);self.assertIn('permission_required',text)
  p=preview_csv(self.s,text);self.assertEqual(p['summary']['unchanged'],1)
  import csv,io
  rows=list(csv.DictReader(io.StringIO(text.lstrip('\ufeff'))));fields=[k for k in rows[0] if k!='permission_required'];out=io.StringIO();w=csv.DictWriter(out,fieldnames=fields);w.writeheader();w.writerows([{k:r[k] for k in fields} for r in rows]);self.assertEqual(preview_csv(self.s,out.getvalue())['summary']['unchanged'],1)
 def test_permission_batch_confirmation_and_history(self):
  a=self.create(permission_required=False);b=self.create(permission_required=True);items=[{'id':o['id'],'version':o['version']} for o in [a,b]]
  with self.assertRaises(APIError):edit_batch(self.s,'Author',items,{'permission_required':True},[])
  result=edit_batch(self.s,'Author',items,{'permission_required':True},['permission_required'])
  self.assertEqual(result['changed'],1);self.assertTrue(self.s.get(a['id'])['permission_required']);self.assertFalse(self.s.history(a['id'])[-1]['payload']['permission_required'])
 def test_expanded_geometry_and_whole_shape_bounds(self):
  for g in [{'type':'point','points':[[-200,-100]]},{'type':'circle','points':[[-200,-100],[-150,-100]]},{'type':'slot','points':[[-200,-100],[-100,-100],[-150,-80]]}]:
   o=self.create(geometry=g);self.assertEqual(o['geometry']['type'],g['type'])
  for g in [{'type':'point','points':[[-721,0]]},{'type':'circle','points':[[-710,0],[-300,0]]}]:
   with self.assertRaises(APIError):self.create(geometry=g)
  self.assertEqual(WORKSPACE_BOUNDS,(-720,-720,2160,1440))
