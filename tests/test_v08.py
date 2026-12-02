"""Line-segment floors, legacy compatibility, revision safety and CSV round trips."""
import csv
import http.client
import io
import json
from pathlib import Path
import sys
import tempfile
import threading
import unittest
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from server import Store, AppServer, APIError, validate_object
from csv_io import COLUMNS, export_csv, preview_csv, apply_preview
from backup_support import make_backup, restore_backup


class LineTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.path=Path(self.tmp.name)/'data/map.sqlite3';self.store=Store(self.path)
        self.base=next(o for o in self.store.list_objects() if o['category']=='route')
        self.route={**self.base,'external_id':'CABLE-1','title':'Cable between floors','geometry':{'type':'line','points':[[100,100],[200,100],[200,200],[300,200],[400,200],[400,300]],'segment_floors':['ground','ground','upper','upper','ground']}}
    def tearDown(self):self.tmp.cleanup()
    def csv_rows(self,columns,rows):
        out=io.StringIO(newline='');writer=csv.DictWriter(out,fieldnames=columns);writer.writeheader();writer.writerows(rows);return out.getvalue()
    def record(self,o):return list(csv.DictReader(io.StringIO(export_csv(self.store,[o]).lstrip('\ufeff'))))[0]

    def test_validation_legacy_and_canonical_single_floor(self):
        self.assertNotIn('segment_floors',validate_object(self.base)['geometry'])
        g=validate_object(self.route);self.assertEqual(g['geometry'],self.route['geometry']);self.assertEqual(g['floor_id'],'ground')
        uniform={**self.route,'geometry':{**self.route['geometry'],'segment_floors':['upper']*5}}
        checked=validate_object(uniform);self.assertEqual(checked['floor_id'],'upper');self.assertNotIn('segment_floors',checked['geometry'])

    def test_invalid_assignments_limits_and_zero_length_edges(self):
        for ids in (None,'ground',[],['ground'],['ground']*6,['ground',{},'upper','upper','ground'],['ground','bad','upper','upper','ground']):
            with self.subTest(ids=ids),self.assertRaises(APIError):validate_object({**self.route,'geometry':{**self.route['geometry'],'segment_floors':ids}})
        with self.assertRaises(APIError):validate_object({**self.route,'geometry':{'type':'point','points':[[1,1]],'segment_floors':[]}})
        with self.assertRaises(APIError):validate_object({**self.route,'geometry':{'type':'line','points':[[100,100],[100,100],[200,200]],'segment_floors':['ground','upper']}})
        points=[[i,100] for i in range(500)];ids=['ground' if i%2 else 'upper' for i in range(499)]
        self.assertEqual(len(validate_object({**self.route,'geometry':{'type':'line','points':points,'segment_floors':ids}})['geometry']['points']),500)

    def test_persistence_conflict_delete_restore_and_backup(self):
        first=self.store.mutate('First','create',data=self.route)
        changed=self.store.mutate('Second','update',first['id'],version=first['version'],data={**first,'description':'Updated description'})
        with self.assertRaises(APIError) as err:self.store.mutate('First','update',first['id'],version=first['version'],data=first)
        self.assertEqual(err.exception.status,409);self.assertEqual(err.exception.extra['current']['geometry'],first['geometry'])
        deleted=self.store.mutate('Second','delete',first['id'],version=changed['version']);self.assertTrue(deleted['deleted'])
        restored=self.store.mutate('First','restore',first['id'],version=deleted['version'],restore_version=1)
        self.assertEqual(restored['geometry'],first['geometry']);self.assertEqual(len(self.store.history(first['id'])),4)
        snapshot=Path(self.tmp.name)/'backup/snapshot.sqlite3';make_backup(self.path,snapshot)
        target=Path(self.tmp.name)/'restore/map.sqlite3';restore_backup(snapshot,target)
        self.assertEqual(Store(target).get(first['id'])['geometry'],first['geometry'])
        exported=self.store.export();self.assertTrue(any(o['geometry'].get('segment_floors') for o in exported['objects']))

    def test_csv_roundtrip_and_optional_column_protection(self):
        saved=self.store.mutate('Test','create',data=self.route);record=self.record(saved)
        self.assertEqual(record['segment_floors'],'ground | ground | upper | upper | ground')
        preview=preview_csv(self.store,export_csv(self.store));self.assertFalse(preview['errors']);self.assertEqual(preview['summary']['update'],0)
        old_columns=[c for c in COLUMNS if c!='segment_floors'];old={k:record[k] for k in old_columns};old['name']='Renamed cable'
        preview=preview_csv(self.store,self.csv_rows(old_columns,[old]));self.assertFalse(preview['errors']);self.assertEqual(preview['changes'][0]['payload']['geometry'],saved['geometry'])
        apply_preview(self.store,preview,'CSV','legacy.csv')
        old['coordinates']='(100,100),(200,200)'
        self.assertEqual(preview_csv(self.store,self.csv_rows(old_columns,[old]))['summary']['errors'],1)
        record['segment_floors']='';record['floor']='upper'
        preview=preview_csv(self.store,self.csv_rows(COLUMNS,[record]));self.assertFalse(preview['errors']);g=preview['changes'][0]['payload'];self.assertNotIn('segment_floors',g['geometry']);self.assertEqual(g['floor_id'],'upper')

    def test_csv_new_object_floor_assignment_and_stale_import(self):
        row=self.record(self.route);row['external_id']='NEW-CABLE';row['segment_floors']='ground | upper | upper | ground | upper'
        preview=preview_csv(self.store,self.csv_rows(COLUMNS,[row]));self.assertFalse(preview['errors']);apply_preview(self.store,preview,'Test','new.csv')
        saved=next(o for o in self.store.list_objects() if o['external_id']=='NEW-CABLE');self.assertEqual(saved['geometry']['segment_floors'][1],'upper')
        row['name']='CSV change';stale=preview_csv(self.store,self.csv_rows(COLUMNS,[row]));self.store.mutate('Other','update',saved['id'],version=saved['version'],data={**saved,'description':'Concurrent property update'})
        with self.assertRaises(APIError):apply_preview(self.store,stale,'Test','stale.csv')
        row['segment_floors']='ground | nonexistent'
        self.assertEqual(preview_csv(self.store,self.csv_rows(COLUMNS,[row]))['summary']['errors'],1)


class LineHttpTests(unittest.TestCase):
    def test_real_http_geometry_and_import_export(self):
        with tempfile.TemporaryDirectory() as directory:
            store=Store(Path(directory)/'map.sqlite3');server=AppServer(('127.0.0.1',0),store)
            thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start();cookie=None
            def req(method,path,data=None):
                nonlocal cookie
                c=http.client.HTTPConnection('127.0.0.1',server.server_port,timeout=10);h={'Content-Type':'application/json'}
                if cookie:h['Cookie']=cookie
                c.request(method,path,json.dumps(data) if data is not None else None,h);r=c.getresponse();raw=r.read();status=r.status
                if r.getheader('Set-Cookie'):cookie=r.getheader('Set-Cookie').split(';')[0]
                value=json.loads(raw) if 'application/json' in r.getheader('Content-Type','') else raw.decode('utf-8');c.close();return status,value
            try:
                base=next(o for o in store.list_objects() if o['category']=='route');route={**base,'external_id':'HTTP-CABLE','geometry':{'type':'line','points':[[100,100],[200,100],[200,300]],'segment_floors':['ground','upper']}}
                self.assertEqual(req('POST','/api/objects',route)[0],401);self.assertEqual(req('POST','/api/session',{'username':'Test'})[0],200)
                status,saved=req('POST','/api/objects',route);self.assertEqual(status,201);self.assertEqual(saved['geometry']['segment_floors'],['ground','upper'])
                status,text=req('GET','/api/export.csv');self.assertEqual(status,200);self.assertIn('ground | upper',text)
                status,preview=req('POST','/api/import/preview',{'csv':text,'filename':'roundtrip.csv'});self.assertEqual(status,200);self.assertEqual(preview['summary']['update'],0)
                self.assertEqual(req('POST','/api/import/apply',{'token':preview['token']})[0],200)
                self.assertEqual(req('GET','/api/objects/'+saved['id']+'/history')[1]['revisions'][0]['payload']['geometry'],saved['geometry'])
            finally:server.shutdown();server.server_close();thread.join()
