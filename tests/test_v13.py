"""Rolling snapshot recovery, retention, error handling and admin-only status."""
from contextlib import closing
from datetime import datetime, timedelta, timezone
import io
import json
from pathlib import Path
import sqlite3
import tempfile
import threading
import unittest
from unittest.mock import patch
from PIL import Image
from backup_support import make_backup, restore_backup
from rolling_backup import RollingBackup, snapshot_manifest
from server import Store
from photos import upload_photo
import test_v07 as account_helpers


class BackupTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.store = Store(Path(self.temp.name)/'data/freia.sqlite3')
        self.backup = RollingBackup(self.store)
        self.now = datetime(2026,11,24,10,tzinfo=timezone.utc)

    def tearDown(self):
        self.backup.stop()
        self.temp.cleanup()

    def snapshots(self):
        return sorted(self.backup.directory.glob('freia-auto-*.sqlite3'))

    def photo(self, colour):
        out = io.BytesIO();Image.new('RGB',(50,50),colour).save(out,'PNG')
        return upload_photo(self.store,out.getvalue(),'Author')

    def test_hourly_daily_restart_and_calendar_retention(self):
        self.assertTrue(self.backup.run_due(self.now))
        original = self.snapshots()[0].read_bytes()
        self.assertFalse(self.backup.run_due(self.now+timedelta(minutes=59)))
        restart = RollingBackup(self.store)
        self.assertEqual(restart.status()['last_success'], self.now.isoformat(timespec='seconds'))
        self.assertFalse(restart.run_due(self.now+timedelta(minutes=59)))
        self.assertTrue(restart.run_due(self.now+timedelta(hours=1)))
        self.assertNotEqual(self.snapshots()[0].read_bytes(),original)
        manual = self.backup.directory/'manual.sqlite3';manual.write_bytes(b'untouched')
        for days in (1,2,3):self.assertTrue(self.backup.run_due(self.now+timedelta(days=days)))
        self.assertEqual([p.name for p in self.snapshots()],['freia-auto-2026-11-25.sqlite3','freia-auto-2026-11-26.sqlite3','freia-auto-2026-11-27.sqlite3'])
        self.assertEqual(manual.read_bytes(),b'untouched')
        self.assertTrue(self.backup.run_due(self.now+timedelta(days=8)))
        self.assertEqual(len(self.snapshots()),1) # No invented offline-day snapshots.

    def test_worker_starts_on_server_startup_and_stops_cleanly(self):
        ready=threading.Event();original=self.backup.run_due
        def first_run():
            result=original();ready.set();return result
        with patch.object(self.backup,'run_due',side_effect=first_run):
            self.backup.start()
            self.assertTrue(ready.wait(5))
            self.assertTrue(self.backup.thread.is_alive())
            self.backup.stop()
        self.assertFalse(self.backup.thread.is_alive())
        self.assertTrue(self.backup.status()['last_success'])

    def test_failed_copy_preserves_today_and_expired_snapshots(self):
        self.backup.run_due(self.now)
        before = self.snapshots()[0].read_bytes()
        with patch('rolling_backup.make_backup',side_effect=OSError('Disk full')),self.assertLogs(level='ERROR'):
            self.assertFalse(self.backup.run_due(self.now+timedelta(days=4)))
        self.assertEqual(self.snapshots()[0].read_bytes(),before)
        self.assertIsNotNone(self.backup.status()['error'])
        self.assertEqual(list(self.backup.directory.glob('.pending-*')),[])
        self.assertTrue(self.backup.run_due(self.now+timedelta(days=4,minutes=1)))
        self.assertIsNone(self.backup.status()['error'])

    def test_atomic_replacement_failure_keeps_previous_snapshot(self):
        self.backup.run_due(self.now);before=self.snapshots()[0].read_bytes()
        with patch('pathlib.Path.replace',side_effect=OSError('Replace failed')),self.assertLogs(level='ERROR'):
            self.assertFalse(self.backup.run_due(self.now+timedelta(hours=1)))
        self.assertEqual(self.snapshots()[0].read_bytes(),before)

    def test_embedded_manifest_restores_database_photos_and_manual_resnapshot(self):
        photo=self.photo('red');base=self.store.list_objects()[0]
        record=self.store.mutate('Author','create',data={**base,'title':'Restore me','external_id':'','photos':[{'id':photo['id'],'caption':'Photo'}],'main_photo':photo['id']})
        record=self.store.mutate('Author','update',record['id'],version=record['version'],data={**record,'photos':[],'main_photo':None})
        self.assertTrue(self.backup.run_due(self.now));snapshot=self.snapshots()[0]
        self.assertFalse(snapshot.with_suffix('.sqlite3.manifest.json').exists())
        restored=Path(self.temp.name)/'restored/map.sqlite3'
        restore_backup(snapshot,restored);other=Store(restored)
        self.assertEqual(other.get(record['id'])['title'],'Restore me')
        self.assertEqual((other.media_dir/(photo['id']+'.jpg')).read_bytes(),(self.store.media_dir/(photo['id']+'.jpg')).read_bytes())
        # Re-snapshotting a restored live DB must not retain its embedded old manifest.
        other.mutate('Author','create',data={**base,'title':'Newer record','external_id':''})
        manual=Path(self.temp.name)/'manual.sqlite3';make_backup(restored,manual)
        with closing(sqlite3.connect(manual)) as db:self.assertIsNone(snapshot_manifest(db))
        result=restore_backup(manual,Path(self.temp.name)/'another/map.sqlite3')
        self.assertTrue(Path(result['database']).exists())

    def test_photo_pool_keeps_references_until_last_snapshot_expires(self):
        photo=self.photo('red');base=self.store.list_objects()[0]
        obj=self.store.mutate('Author','create',data={**base,'external_id':'','photos':[{'id':photo['id'],'caption':''}],'main_photo':photo['id']})
        self.backup.run_due(self.now)
        # Simulate permanent account purge (including historical references).
        with self.store.connect() as db:
            db.execute('DELETE FROM revisions WHERE object_id=?',(obj['id'],));db.execute('DELETE FROM objects WHERE id=?',(obj['id'],))
        self.backup.run_due(self.now+timedelta(days=1))
        pool=self.backup.directory/'images'/(photo['id']+'.jpg');self.assertTrue(pool.exists())
        self.backup.run_due(self.now+timedelta(days=2));self.assertTrue(pool.exists())
        self.backup.run_due(self.now+timedelta(days=3));self.assertFalse(pool.exists())

    def test_backup_photo_copy_blocks_concurrent_live_cleanup(self):
        locked=threading.Event();acquired=threading.Event();writers=[]
        original=make_backup
        def guarded(*args,**kwargs):
            def writer():
                with closing(self.store.connect()) as db:
                    locked.set();db.execute('BEGIN IMMEDIATE');acquired.set();db.rollback()
            t=threading.Thread(target=writer);writers.append(t);t.start()
            self.assertTrue(locked.wait(2));self.assertFalse(acquired.wait(.05))
            return original(*args,**kwargs)
        with patch('rolling_backup.make_backup',side_effect=guarded):self.assertTrue(self.backup.run_due(self.now))
        for t in writers:t.join(3)
        self.assertTrue(acquired.is_set())

    def test_corrupt_retained_snapshot_stops_retention_and_image_cleanup(self):
        self.backup.run_due(self.now)
        self.backup.run_due(self.now+timedelta(days=1))
        latest=self.snapshots()[1];latest.write_bytes(b'not a database')
        with self.assertLogs(level='ERROR'):
            self.assertFalse(self.backup.run_due(self.now+timedelta(days=3)))
        self.assertTrue(self.snapshots()[0].name.endswith('2026-11-24.sqlite3'))
        self.assertIsNotNone(self.backup.status()['error'])


class BackupHTTPTests(unittest.TestCase):
    setUp=account_helpers.AccountsTests.setUp
    tearDown=account_helpers.AccountsTests.tearDown
    req=account_helpers.AccountsTests.req
    login=account_helpers.AccountsTests.login

    def test_status_is_admin_only_and_files_are_not_web_served(self):
        self.server.backups=RollingBackup(self.store)
        self.assertTrue(self.server.backups.run_due())
        self.assertEqual(self.req('GET','/api/admin/backups')[0],403)
        editor,_=self.login('editor');self.assertEqual(self.req('GET','/api/admin/backups',cookie=editor)[0],403)
        admin,_=self.login();status,body,_=self.req('GET','/api/admin/backups',cookie=admin)
        self.assertEqual(status,200);self.assertTrue(body['enabled']);self.assertTrue(body['last_success'])
        self.assertNotIn('images',body)
        for path in ('/Backup/freia-auto-2026-11-24.sqlite3','/data/Backup','/static/../data/Backup'):
            self.assertEqual(self.req('GET',path,cookie=admin)[0],404)
        with self.store.connect() as db:db.execute('UPDATE users SET must_change_password=1 WHERE username=?',('admin',))
        self.assertEqual(self.req('GET','/api/admin/backups',cookie=admin)[0],403)
