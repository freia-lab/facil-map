"""Upgrade, batch atomicity, stable account identity and permanent removal."""
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from server import Store, APIError, AppServer
from accounts import account, manage, public, remove_account, cleanup_photo_files
from version_features import edit_batch
from privacy import publish, readable, grant_asset
from csv_io import export_csv, preview_csv


class FeatureTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.store = Store(Path(self.tmp.name)/'map.sqlite3')
        self.store.create_user('admin', 'original admin password')
        self.store.create_user('owner', 'original owner password')
        with self.store.connect() as db:db.execute("INSERT INTO admin_users VALUES ('admin')")
        self.base = self.store.list_objects()[0]
        a = account(self.store,'admin')
        self.session = {'username':'admin','epoch':a['session_epoch'],'user_id':a['user_id']}

    def tearDown(self):self.tmp.cleanup()

    def obj(self, actor='owner', **patch):
        return self.store.mutate(actor,'create',data={**self.base,'title':'New object','external_id':'','geometry':{'type':'point','points':[[100,100]]},**patch})

    def items(self, *objects):return [{'id':o['id'],'version':o['version']} for o in objects]

    def delete_user(self, count, **patch):
        return remove_account(self.store,self.session,{'username':'owner','version':account(self.store,'owner')['account_version'],'confirm_private_count':count,**patch})

    def test_status_migration_preserves_history_is_idempotent_and_conflicts_stale_clients(self):
        o=self.obj();raw={**o,'status':'verified'}
        with self.store.connect() as db:
            db.execute('UPDATE objects SET payload=? WHERE id=?',(json.dumps(raw),o['id']))
            db.execute('UPDATE revisions SET payload=? WHERE object_id=?',(json.dumps(raw),o['id']))
            db.execute("DELETE FROM metadata WHERE key='v011_initialized'")
        newer=Store(self.store.path);current=newer.get(o['id'])
        self.assertEqual(current['status'],'');self.assertEqual(current['version'],o['version']+1)
        self.assertEqual(newer.history(o['id'])[-1]['payload']['status'],'verified')
        self.assertEqual(Store(self.store.path).get(o['id']),current)
        self.assertTrue(self.store.path.with_name('map.pre-v0.11.sqlite3').exists())
        with self.assertRaises(APIError) as e:newer.mutate('owner','update',o['id'],data=o,version=o['version'])
        self.assertEqual(e.exception.status,409)

    def test_status_csv_roundtrip_and_legacy_values_are_unassigned(self):
        o=self.obj(status='warning');p=preview_csv(self.store,export_csv(self.store,[o]),'owner')
        self.assertEqual(p['summary']['unchanged'],1)
        for old in ('sample','verified','unverified','out-of-service'):
            self.assertEqual(self.obj(status=old)['status'],'')
        for invalid in (None,[],{},'broken'):
            with self.assertRaises(APIError):self.obj(status=invalid)

    def test_batch_mixed_review_and_per_object_linked_history(self):
        a=self.obj(status='working');b=self.obj(status='warning')
        with self.assertRaises(APIError) as e:edit_batch(self.store,'owner',self.items(a,b),{'status':'out-of-order'},[])
        self.assertEqual(e.exception.extra['mixed_fields'],['status'])
        self.assertEqual(self.store.get(a['id'])['version'],1)
        result=edit_batch(self.store,'owner',self.items(a,b),{'status':'out-of-order'},['status'])
        self.assertEqual(result['changed'],2)
        for o in result['objects']:
            self.assertEqual(o['status'],'out-of-order');self.assertEqual(o['geometry'],a['geometry'])
            self.assertEqual(self.store.history(o['id'])[0]['batch_id'],result['batch_id'])
        same=edit_batch(self.store,'owner',self.items(*result['objects']),{'status':'out-of-order'},[])
        self.assertEqual(same['changed'],0)

    def test_batch_stale_invalid_or_private_rolls_back_every_object(self):
        a=self.obj();b=self.obj();self.store.mutate('owner','update',b['id'],data={**b,'title':'Changed'},version=1)
        with self.assertRaises(APIError):edit_batch(self.store,'owner',self.items(a,b),{'description':{'mode':'replace','value':'new'}},[])
        self.assertEqual(self.store.get(a['id'])['description'],a['description'])
        secret=self.obj(visibility='private')
        with self.assertRaises(APIError) as e:edit_batch(self.store,'admin',self.items(a,secret),{'status':'warning'},[])
        self.assertEqual(e.exception.status,404)
        full=self.obj(tags=[str(i) for i in range(30)])
        with self.assertRaises(APIError):edit_batch(self.store,'owner',self.items(a,full),{'tags':{'mode':'add','values':['extra']}},[])
        self.assertEqual(self.store.get(a['id'])['version'],1)

    def test_batch_keyword_operations_description_append_and_icon_restriction(self):
        a=self.obj(tags=['a','b'],description='First');b=self.obj(tags=['b','c'],description='Second')
        r=edit_batch(self.store,'owner',self.items(a,b),{'tags':{'mode':'add','values':['b','d']},'description':{'mode':'append','value':'Note'}},[])
        self.assertEqual(r['objects'][0]['tags'],['a','b','d']);self.assertEqual(r['objects'][1]['description'],'Second\n\nNote')
        r=edit_batch(self.store,'owner',self.items(*r['objects']),{'tags':{'mode':'remove','values':['b']}},[])
        self.assertEqual(r['objects'][0]['tags'],['a','d'])
        line=self.obj(geometry={'type':'line','points':[[0,0],[10,10]]})
        with self.assertRaises(APIError):edit_batch(self.store,'owner',self.items(line),{'icon':'water'},[])

    def test_rename_keeps_identity_ownership_assets_and_author_snapshots(self):
        o=self.obj(visibility='private');old=account(self.store,'owner');pid='a'*64
        grant_asset(self.store,'photo',pid,'owner')
        data={**public(old),'new_username':'new owner'}
        manage(self.store,'admin','owner',data,epoch=self.session['epoch'])
        current=account(self.store,'new owner')
        self.assertEqual(current['user_id'],old['user_id']);self.assertEqual(current['password_hash'],old['password_hash'])
        self.assertEqual(self.store.get(o['id'])['owner'],'new owner')
        revision=self.store.history(o['id'])[0]
        self.assertEqual(revision['changed_by'],'owner');self.assertTrue(readable(revision['payload'],'new owner'))
        with self.store.connect() as db:self.assertEqual(db.execute('SELECT username FROM asset_grants WHERE id=?',(pid,)).fetchone()[0],'new owner')
        self.assertTrue(self.store.authenticate('new owner','original owner password'))
        with self.assertRaises(APIError):manage(self.store,'admin','new owner',{**public(current),'new_username':'ADMIN'},epoch=self.session['epoch'])

    def test_remove_deletes_private_trash_orphans_and_preserves_shared_references(self):
        private=self.obj(visibility='private');trash=self.obj(visibility='private')
        self.store.mutate('owner','delete',trash['id'],version=1)
        shared=self.obj();pid='b'*64;doc='c'*64;kept='d'*64
        with self.store.connect() as db:
            db.execute('INSERT INTO photos VALUES (?,?,?,?,?,?)',(pid,1,1,1,'now','owner'))
            db.execute('INSERT INTO documents VALUES (?,?,?)',(doc,'text/plain',b'secret'))
            db.execute('INSERT INTO documents VALUES (?,?,?)',(kept,'text/plain',b'keep'))
            for kind,asset in [('photo',pid),('document',doc),('document',kept)]:grant_asset(self.store,kind,asset,'owner',db=db)
            grant_asset(self.store,'document',kept,'admin',db=db)
        for suffix in ('.jpg','.thumb.jpg'):(self.store.media_dir/(pid+suffix)).write_bytes(b'photo')
        result=self.delete_user(2);self.assertEqual(result['private_count'],2)
        for o in (private,trash):
            with self.assertRaises(APIError):self.store.get(o['id'])
        self.assertEqual(self.store.get(shared['id'])['title'],shared['title']);self.assertEqual(self.store.history(shared['id'])[0]['changed_by'],'owner')
        self.assertIsNone(account(self.store,'owner'))
        with self.store.connect() as db:
            self.assertFalse(db.execute('SELECT 1 FROM photos WHERE id=?',(pid,)).fetchone())
            self.assertFalse(db.execute('SELECT 1 FROM documents WHERE id=?',(doc,)).fetchone())
            self.assertTrue(db.execute('SELECT 1 FROM documents WHERE id=?',(kept,)).fetchone())
            self.assertEqual(db.execute('SELECT COUNT(*) FROM revisions WHERE object_id IN (?,?)',(private['id'],trash['id'])).fetchone()[0],0)
        self.assertFalse((self.store.media_dir/(pid+'.jpg')).exists())

    def test_recreated_name_cannot_read_prepublish_history(self):
        secret=self.obj(visibility='private');shared=publish(self.store,'owner',self.items(secret))[0]
        self.delete_user(0);self.store.create_user('owner','new owner password')
        history=self.store.history(shared['id'])
        self.assertFalse(readable(history[-1]['payload'],'owner'))
        self.assertTrue(readable(history[0]['payload'],'owner'))

    def test_delete_rechecks_count_version_permissions_and_self(self):
        self.obj(visibility='private')
        for data in ({'confirm_private_count':0},{'version':0},{'username':'admin'}):
            with self.assertRaises(APIError):self.delete_user(1,**data)
        bad={**self.session,'user_id':'wrong'}
        with self.assertRaises(APIError):remove_account(self.store,bad,{'username':'owner','version':1,'confirm_private_count':1})
        self.assertIsNotNone(account(self.store,'owner'))

    def test_photo_cleanup_retries_without_rolling_back_account_removal(self):
        pid='e'*64
        with self.store.connect() as db:
            db.execute('INSERT INTO photos VALUES (?,?,?,?,?,?)',(pid,1,1,1,'now','owner'))
            grant_asset(self.store,'photo',pid,'owner',db=db)
        file=self.store.media_dir/(pid+'.jpg');file.write_bytes(b'photo')
        with patch.object(Path,'unlink',side_effect=PermissionError('temporarily busy')):
            self.delete_user(0)
        self.assertIsNone(account(self.store,'owner'));self.assertTrue(file.exists())
        with self.store.connect() as db:
            self.assertFalse(db.execute('SELECT 1 FROM photos WHERE id=?',(pid,)).fetchone())
            self.assertTrue(db.execute('SELECT 1 FROM pending_photo_deletions WHERE id=?',(pid,)).fetchone())
        cleanup_photo_files(self.store);self.assertFalse(file.exists())

    def test_removed_identity_cannot_complete_pending_upload_or_batch(self):
        import io
        from PIL import Image
        from photos import upload_photo
        row=account(self.store,'owner');session={'username':'owner','epoch':row['session_epoch'],'user_id':row['user_id']}
        self.delete_user(0);self.store.create_user('owner','replacement owner password')
        raw=io.BytesIO();Image.new('RGB',(2,2),'red').save(raw,'PNG')
        with self.assertRaises(APIError) as error:upload_photo(self.store,raw.getvalue(),'owner',session=session)
        self.assertEqual(error.exception.status,401)
        with self.assertRaises(APIError):edit_batch(self.store,'owner',self.items(self.base),{'status':'warning'},[],session=session)
        self.assertEqual(self.store.get(self.base['id'])['version'],self.base['version'])


import test_v07 as account_test_helpers
class FeatureHTTPTests(unittest.TestCase):
    setUp=account_test_helpers.AccountsTests.setUp
    tearDown=account_test_helpers.AccountsTests.tearDown
    req=account_test_helpers.AccountsTests.req
    login=account_test_helpers.AccountsTests.login
    update=account_test_helpers.AccountsTests.update

    def test_rename_and_delete_revoke_sessions_even_after_name_recreation(self):
        admin,_=self.login();editor,_=self.login('editor')
        self.assertEqual(self.req('PUT','/api/admin/users',self.update('editor',new_username='renamed'),admin)[0],200)
        self.assertIsNone(self.req('GET','/api/session',cookie=editor)[1]['username'])
        renamed,_=self.login('renamed','original editor password')
        old=account(self.store,'renamed')
        body={'username':'renamed','version':old['account_version']}
        self.assertEqual(self.req('POST','/api/admin/users/delete-preview',body,renamed)[0],403)
        self.assertEqual(self.req('POST','/api/admin/users/delete-preview',body,admin)[1]['private_count'],0)
        self.assertEqual(self.req('DELETE','/api/admin/users',{**body,'confirm_private_count':0},admin)[0],200)
        self.store.create_user('renamed','new temporary password')
        # Reinsert a cached token too: DB identity checks must be sufficient.
        self.server.sessions[renamed.split('=')[1]]={'username':'renamed','epoch':1,'user_id':old['user_id'],'expires':10**12}
        self.assertIsNone(self.req('GET','/api/session',cookie=renamed)[1]['username'])

    def test_batch_authentication_demo_privacy_and_version_endpoint(self):
        self.assertEqual(self.req('GET','/api/version')[1]['version'],'0.13.3')
        self.assertEqual(self.req('POST','/api/object-batch-edit',{})[0],401)
        editor,_=self.login('editor');a=self.store.list_objects()[0]
        body={'objects':[{'id':a['id'],'version':a['version']}],'changes':{'status':'warning'}}
        self.assertEqual(self.req('POST','/api/object-batch-edit',body,editor,{'Origin':'https://other.invalid'})[0],403)
        self.assertEqual(self.req('POST','/api/object-batch-edit',body,editor)[0],200)


if __name__=='__main__':unittest.main()
