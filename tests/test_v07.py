"""Account lifecycle, migration, HTTP permissions and concurrent administration."""
import concurrent.futures
import http.client
import json
from pathlib import Path
import sqlite3
import sys
import tempfile
import threading
import unittest
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from server import Store, AppServer, APIError
from accounts import account, manage, public


class AccountsTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.store=Store(Path(self.tmp.name)/'map.sqlite3')
        self.store.create_user('admin','original admin password')
        self.store.create_user('editor','original editor password')
        with self.store.connect() as db:db.execute('INSERT INTO admin_users VALUES (?)',('admin',))
        self.server=AppServer(('127.0.0.1',0),self.store,auth='accounts')
        self.thread=threading.Thread(target=self.server.serve_forever,daemon=True);self.thread.start()

    def tearDown(self):
        self.server.shutdown();self.server.server_close();self.thread.join();self.tmp.cleanup()

    def req(self,method,path,data=None,cookie=None,extra=None):
        headers={'Content-Type':'application/json'}
        if cookie:headers['Cookie']=cookie
        headers.update(extra or {})
        c=http.client.HTTPConnection('127.0.0.1',self.server.server_port,timeout=10)
        c.request(method,path,json.dumps(data) if data is not None else None,headers)
        r=c.getresponse();raw=r.read();out=json.loads(raw);status=r.status
        cookie=r.getheader('Set-Cookie');c.close()
        return status,out,cookie.split(';')[0] if cookie else None

    def login(self,name='admin',password=None):
        status,data,cookie=self.req('POST','/api/session',{'username':name,'password':password or 'original '+name+' password'})
        self.assertEqual(status,200,data)
        return cookie,data

    def update(self,name,**patch):
        return {**public(account(self.store,name)),**patch}

    def test_permissions_and_secret_free_listing(self):
        self.assertEqual(self.req('GET','/api/admin/users')[0],401)
        editor,_=self.login('editor')
        for method in ('GET','POST','PUT'):
            self.assertEqual(self.req(method,'/api/admin/users',{},editor)[0],403)
        admin,_=self.login()
        status,data,_=self.req('GET','/api/admin/users',cookie=admin)
        self.assertEqual(status,200)
        self.assertEqual(set(data['users'][0]),{'username','role','active','version','must_change_password'})
        self.assertNotIn('password_hash',json.dumps(data))
        self.assertEqual(self.req('POST','/api/admin/users',{},admin,{'Origin':'https://other.invalid'})[0],403)

    def test_temporary_password_restricts_all_writes_then_self_change(self):
        admin,_=self.login()
        create={'username':'new','password':'temporary password','role':'admin','active':True}
        self.assertEqual(self.req('POST','/api/admin/users',create,admin)[0],201)
        cookie,s=self.login('new','temporary password')
        self.assertTrue(s['must_change_password']);self.assertFalse(s['is_admin'])
        for path,data in [('/api/objects',{}),('/api/layers',{}),('/api/map-settings',{}),('/api/import/preview',{}),('/api/admin/users',create)]:
            self.assertEqual(self.req('POST',path,data,cookie)[0],403,path)
        status,s,fresh=self.req('POST','/api/account/password',{'current_password':'temporary password','new_password':'new personal password','confirm_password':'new personal password'},cookie)
        self.assertEqual(status,200);self.assertFalse(s['must_change_password']);self.assertTrue(s['is_admin'])
        self.assertIsNone(self.req('GET','/api/session',cookie=cookie)[1]['username'])
        self.assertEqual(self.req('GET','/api/admin/users',cookie=fresh)[0],200)
        self.assertEqual(self.req('POST','/api/session',{'username':'new','password':'temporary password'})[0],401)

    def test_reset_deactivation_reactivation_and_history_preservation(self):
        admin,_=self.login();editor,_=self.login('editor');second,_=self.login('editor')
        before=self.store.export()['revisions']
        data=self.update('editor',password='replacement temporary password')
        self.assertEqual(self.req('PUT','/api/admin/users',data,admin)[0],200)
        for cookie in (editor,second):
            self.assertIsNone(self.req('GET','/api/session',cookie=cookie)[1]['username'])
            self.assertEqual(self.req('POST','/api/objects',{},cookie)[0],401)
        new,_=self.login('editor','replacement temporary password')
        self.assertEqual(self.req('PUT','/api/admin/users',self.update('editor',active=False),admin)[0],200)
        self.assertIsNone(self.req('GET','/api/session',cookie=new)[1]['username'])
        self.assertEqual(self.req('POST','/api/session',{'username':'editor','password':'replacement temporary password'})[0],401)
        self.assertEqual(self.req('PUT','/api/admin/users',self.update('editor',active=True),admin)[0],200)
        self.login('editor','replacement temporary password')
        self.assertEqual(self.store.export()['revisions'],before)

    def test_last_admin_stale_update_duplicate_and_role_change(self):
        admin,_=self.login()
        for patch in ({'active':False},{'role':'editor'}):
            self.assertEqual(self.req('PUT','/api/admin/users',self.update('admin',**patch),admin)[0],409)
        stale=self.update('editor')
        self.assertEqual(self.req('PUT','/api/admin/users',self.update('editor',role='admin'),admin)[0],200)
        self.assertEqual(self.req('PUT','/api/admin/users',stale,admin)[0],409)
        self.assertEqual(self.req('POST','/api/admin/users',{'username':'EDITOR','role':'editor','active':True,'password':'some temporary password'},admin)[0],409)
        editor,_=self.login('editor')
        self.assertEqual(self.req('PUT','/api/admin/users',self.update('admin',role='editor'),admin)[0],200)
        self.assertIsNone(self.req('GET','/api/session',cookie=admin)[1]['username'])
        self.assertEqual(self.req('GET','/api/admin/users',cookie=editor)[0],200)

    def test_password_validation_throttling_and_other_session_revocation(self):
        cookie,_=self.login('editor');other,_=self.login('editor')
        base={'current_password':'original editor password','new_password':'new editor password','confirm_password':'new editor password'}
        for patch in ({'current_password':'wrong'},{'confirm_password':'different'},{'new_password':'short','confirm_password':'short'},{'new_password':'original editor password','confirm_password':'original editor password'}):
            self.assertIn(self.req('POST','/api/account/password',{**base,**patch},cookie)[0],(400,403))
        status,_,fresh=self.req('POST','/api/account/password',base,cookie);self.assertEqual(status,200)
        self.assertIsNone(self.req('GET','/api/session',cookie=other)[1]['username'])
        self.assertEqual(self.req('GET','/api/session',cookie=fresh)[1]['username'],'editor')
        for _ in range(10):self.assertEqual(self.req('POST','/api/account/password',{**base,'current_password':'wrong'},fresh)[0],403)
        self.assertEqual(self.req('POST','/api/account/password',{**base,'current_password':'wrong'},fresh)[0],429)

    def test_recovery_preserves_role_and_revokes_sessions(self):
        admin,_=self.login();self.store.create_user('admin','recovered password')
        self.assertIsNone(self.req('GET','/api/session',cookie=admin)[1]['username'])
        self.assertTrue(account(self.store,'admin')['is_admin'])
        self.login('admin','recovered password')

    def test_concurrent_demotions_leave_one_active_admin(self):
        with self.store.connect() as db:db.execute('INSERT INTO admin_users VALUES (?)',('editor',))
        def demote(name):
            old=account(self.store,name)
            try:
                return manage(self.store,name,name,{'role':'editor','active':True,'version':old['account_version']},epoch=old['session_epoch'])
            except APIError as e:return e.status
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:results=list(pool.map(demote,['admin','editor']))
        self.assertEqual(sum(isinstance(x,dict) for x in results),1);self.assertIn(409,results)
        with self.store.connect() as db:self.assertEqual(db.execute('SELECT count(*) FROM users JOIN admin_users USING(username) WHERE active=1').fetchone()[0],1)

    def test_legacy_migration_keeps_passwords_roles_and_snapshots(self):
        with self.store.connect() as db:
            db.execute('DROP TABLE account_events')
            db.execute('ALTER TABLE users RENAME TO users_new')
            db.execute('CREATE TABLE users(username TEXT PRIMARY KEY,salt TEXT NOT NULL,password_hash TEXT NOT NULL)')
            db.execute('INSERT INTO users SELECT username,salt,password_hash FROM users_new')
            db.execute('DROP TABLE users_new')
        migrated=Store(self.store.path)
        self.assertTrue(migrated.authenticate('admin','original admin password'))
        self.assertTrue(account(migrated,'admin')['is_admin'])
        self.assertFalse(account(migrated,'admin')['must_change_password'])
        self.assertTrue(self.store.path.with_name('map.pre-v0.7.sqlite3').exists())
