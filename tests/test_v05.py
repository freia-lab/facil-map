"""Icon persistence through revision history, layer changes and CSV compatibility."""
from pathlib import Path
import csv,io,json,sys,tempfile,unittest
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from server import Store,APIError,ICON_IDS
from csv_io import export_csv,preview_csv,apply_preview

class IconTests(unittest.TestCase):
 def setUp(self):
  self.temp=tempfile.TemporaryDirectory();self.path=Path(self.temp.name)/'map.sqlite3';self.store=Store(self.path);self.obj=next(o for o in self.store.list_objects() if o['category']=='air')
 def tearDown(self):self.temp.cleanup()
 def test_catalog_validation_and_no_history_rewrite(self):
  self.assertEqual(len(ICON_IDS),20);before=self.store.get(self.obj['id']);Store(self.path);self.assertEqual(self.store.get(self.obj['id']),before)
  for bad in ('bad-icon','<svg>',[],False):
   with self.assertRaises(APIError):self.store.mutate('Test','update',self.obj['id'],data={**self.obj,'icon':bad},version=self.obj['version'])
 def test_override_save_restore_and_duplicate(self):
  o=self.store.mutate('Test','update',self.obj['id'],data={**self.obj,'icon':'warning'},version=self.obj['version'])
  copy=self.store.mutate('Test','create',data={**o,'external_id':''});self.assertNotEqual(copy['id'],o['id']);self.assertEqual(copy['icon'],'warning')
  changed=self.store.mutate('Other','update',o['id'],data={**o,'icon':'network'},version=o['version'])
  with self.assertRaises(APIError):self.store.mutate('Stale','update',o['id'],data=o,version=o['version'])
  restored=self.store.mutate('Test','restore',o['id'],version=changed['version'],restore_version=o['version']);self.assertEqual(restored['icon'],'warning')
 def test_layer_default_and_reassignment_preserve_override(self):
  layer=self.store.get_layer('air');self.assertEqual(layer['icon'],'compressed-air')
  result=self.store.mutate_layer('Test','update','air',data={**layer,'icon':'vacuum'},version=layer['version']);self.assertEqual(result['layer']['icon'],'vacuum')
  obj=self.store.mutate('Test','update',self.obj['id'],data={**self.obj,'icon':'warning'},version=self.obj['version'])
  self.store.mutate_layer('Test','delete','air',version=result['layer']['version'],replacement='power');self.assertEqual(self.store.get(obj['id'])['icon'],'warning')
  with self.assertRaises(APIError):self.store.mutate_layer('Test','create',data={'name':'Bad','symbol':'B','color':'#000000','aliases':[],'icon':'bad'})
 def test_csv_roundtrip_omission_and_clear(self):
  o=self.store.mutate('Test','update',self.obj['id'],data={**self.obj,'icon':'warning'},version=self.obj['version'])
  text=export_csv(self.store);self.assertIn('icon',text.splitlines()[0]);self.assertEqual(preview_csv(self.store,text)['summary']['update'],0)
  def edited(include_icon,icon):
   reader=csv.DictReader(io.StringIO(export_csv(self.store).lstrip('\ufeff')));rows=[r for r in reader if r['external_id']==o['external_id']];fields=[f for f in reader.fieldnames if include_icon or f!='icon'];rows[0]['description']='Edited';rows[0]['icon']=icon
   out=io.StringIO();writer=csv.DictWriter(out,fieldnames=fields,extrasaction='ignore');writer.writeheader();writer.writerows(rows);return out.getvalue()
  apply_preview(self.store,preview_csv(self.store,edited(False,'')),'Test','legacy.csv');self.assertEqual(self.store.get(o['id'])['icon'],'warning')
  apply_preview(self.store,preview_csv(self.store,edited(True,'')),'Test','clear.csv');self.assertIsNone(self.store.get(o['id'])['icon'])
  self.assertEqual(preview_csv(self.store,edited(True,'unknown'))['summary']['errors'],1)
