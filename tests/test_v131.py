"""Copied-database missing originals: usable snapshots without false completeness."""
from contextlib import closing
from datetime import timedelta
import json
from pathlib import Path
import sqlite3
import subprocess
import sys
import unittest
from unittest.mock import patch
from backup_support import make_backup, restore_backup, manifest_photo_lists
from rolling_backup import RollingBackup, snapshot_manifest
from server import Store
import test_v13 as backup_helpers
import test_v07 as account_helpers


class MissingOriginalTests(unittest.TestCase):
    setUp=backup_helpers.BackupTests.setUp
    tearDown=backup_helpers.BackupTests.tearDown
    photo=backup_helpers.BackupTests.photo
    snapshots=backup_helpers.BackupTests.snapshots

    def object_with_photos(self, colours=('red',)):
        refs=[self.photo(c) for c in colours]
        obj=self.store.mutate('Author','create',data={**self.store.list_objects()[0], 'external_id':'',
            'photos':[{'id':r['id'],'caption':'Photo'} for r in refs], 'main_photo':refs[0]['id']})
        return obj,refs

    def partials(self):
        return sorted(self.backup.directory.glob('freia-incomplete-*.sqlite3'))

    def test_missing_original_saves_all_data_and_available_photos_with_warning(self):
        obj,refs=self.object_with_photos(('red','blue'));missing=refs[0]['id']+'.jpg'
        (self.store.media_dir/missing).unlink()
        with self.assertLogs(level='WARNING') as logged:self.assertTrue(self.backup.run_due(self.now))
        self.assertEqual(len(logged.records),1);self.assertNotIn('Traceback',logged.output[0])
        self.assertEqual(len(self.partials()),1);self.assertEqual(self.snapshots(),[])
        with closing(sqlite3.connect(self.partials()[0])) as db:
            manifest=snapshot_manifest(db)
            payload=json.loads(db.execute('SELECT payload FROM objects WHERE id=?',(obj['id'],)).fetchone()[0])
        self.assertEqual(manifest['missing_images'],[missing]);self.assertFalse(manifest['complete'])
        self.assertEqual(payload['photos'],obj['photos']);self.assertEqual(self.store.get(obj['id'])['photos'],obj['photos'])
        self.assertEqual(manifest['images'],[refs[1]['id']+'.jpg'])
        status=self.backup.status();self.assertEqual(status['missing_photos'],1);self.assertIsNone(status['error'])
        self.assertIsNone(status['last_success']);self.assertEqual(status['last_snapshot'],self.now.isoformat(timespec='seconds'))

    def test_verified_pool_copy_covers_missing_live_original(self):
        obj,refs=self.object_with_photos();name=refs[0]['id']+'.jpg'
        self.backup.run_due(self.now);(self.store.media_dir/name).unlink()
        with self.assertLogs(level='WARNING'):self.assertTrue(self.backup.run_due(self.now+timedelta(hours=1)))
        self.assertEqual(self.partials(),[])
        self.assertEqual(self.backup.status()['missing_photos'],0);self.assertEqual(self.backup.status()['source_missing_photos'],1)
        self.assertIn('Backup complete',self.backup.status()['warning'])
        restored=Path(self.temp.name)/'restored/db.sqlite3'
        restore_backup(self.snapshots()[0],restored);self.assertTrue((restored.parent/'images'/name).exists())

    def test_incomplete_refreshes_never_replace_or_expire_complete_backups(self):
        original,refs=self.object_with_photos();name=refs[0]['id']+'.jpg'
        self.backup.run_due(self.now);complete=self.snapshots()[0];old_bytes=complete.read_bytes()
        # Remove the old object and history from live data, so only the complete
        # backup still needs this image (a permanent account purge has this effect).
        with self.store.connect() as db:
            db.execute('DELETE FROM revisions WHERE object_id=?',(original['id'],));db.execute('DELETE FROM objects WHERE id=?',(original['id'],))
        _,newrefs=self.object_with_photos(('blue',));newfile=self.store.media_dir/(newrefs[0]['id']+'.jpg');contents=newfile.read_bytes();newfile.unlink()
        with self.assertLogs(level='WARNING'):self.backup.run_due(self.now+timedelta(hours=1))
        with patch('rolling_backup.logging.warning') as warn:
            for days in range(1,5):self.assertTrue(self.backup.run_due(self.now+timedelta(days=days)))
            warn.assert_not_called()
        self.assertEqual(complete.read_bytes(),old_bytes);self.assertTrue((self.backup.directory/'images'/name).exists())
        self.assertEqual(len(self.partials()),3);self.assertEqual(len(self.snapshots()),1)
        self.assertEqual(self.backup.status()['last_success'],self.now.isoformat(timespec='seconds'))
        # Originals copied back: resume normal complete snapshots/retention.
        newfile.write_bytes(contents);now=self.now+timedelta(days=4,hours=1)
        self.assertTrue(self.backup.run_due(now));self.assertIsNone(self.backup.status()['warning'])
        self.assertEqual(self.backup.status()['missing_photos'],0)
        self.assertFalse(complete.exists());self.assertFalse((self.backup.directory/'images'/name).exists())
        self.assertFalse(any(p.name.endswith(now.date().isoformat()+'.sqlite3') for p in self.partials()))

    def test_restart_recovers_partial_status_and_hourly_schedule(self):
        _,refs=self.object_with_photos();(self.store.media_dir/(refs[0]['id']+'.jpg')).unlink()
        with self.assertLogs(level='WARNING'):self.backup.run_due(self.now)
        restart=RollingBackup(self.store);self.assertEqual(restart.status()['missing_photos'],1)
        self.assertIsNone(restart.status()['last_success']);self.assertIsNotNone(restart.status()['warning'])
        self.assertFalse(restart.run_due(self.now+timedelta(minutes=59)))
        with self.assertLogs(level='WARNING'):self.assertTrue(restart.run_due(self.now+timedelta(hours=1)))
        self.assertEqual(len(self.partials()),1)

    def test_restore_requires_explicit_partial_opt_in_and_preserves_photo_references(self):
        obj,refs=self.object_with_photos(('red','blue'));(self.store.media_dir/(refs[0]['id']+'.jpg')).unlink()
        with self.assertLogs(level='WARNING'):self.backup.run_due(self.now)
        target=Path(self.temp.name)/'restore/db.sqlite3'
        with self.assertRaisesRegex(ValueError,'--allow-missing-photos'):restore_backup(self.partials()[0],target)
        self.assertFalse(target.parent.exists())
        result=restore_backup(self.partials()[0],target,allow_missing_photos=True)
        self.assertFalse(result['complete']);self.assertEqual(result['images_restored'],1)
        self.assertEqual(Store(target).get(obj['id'])['photos'],obj['photos'])
        self.assertTrue((target.parent/'images'/(refs[1]['id']+'.jpg')).exists())

    def test_restore_can_preserve_an_already_incomplete_target_before_repair(self):
        obj,refs=self.object_with_photos();self.backup.run_due(self.now)
        (self.store.media_dir/(refs[0]['id']+'.jpg')).unlink()
        result=restore_backup(self.snapshots()[0],self.store.path)
        self.assertTrue(result['complete']);self.assertFalse(result['previous_backup_complete'])
        self.assertTrue((self.store.media_dir/(refs[0]['id']+'.jpg')).exists())
        old=Path(result['previous_database_backup']);manifest=json.loads(old.with_suffix('.sqlite3.manifest.json').read_text())
        self.assertEqual(manifest['missing_images'],[refs[0]['id']+'.jpg'])

    def test_allow_missing_never_ignores_corrupt_or_unexpectedly_lost_backup_images(self):
        _,refs=self.object_with_photos(('red','blue'));(self.store.media_dir/(refs[0]['id']+'.jpg')).unlink()
        with self.assertLogs(level='WARNING'):self.backup.run_due(self.now)
        (self.backup.directory/'images'/(refs[1]['id']+'.jpg')).unlink()
        with self.assertRaisesRegex(ValueError,'Backup photo missing or corrupt'):
            restore_backup(self.partials()[0],Path(self.temp.name)/'bad/db.sqlite3',allow_missing_photos=True)
        # Existing-but-corrupt originals are real errors, even in tolerant mode.
        (self.store.media_dir/(refs[1]['id']+'.jpg')).write_bytes(b'corrupt')
        with self.assertRaisesRegex(ValueError,'Source photo is corrupt'):
            make_backup(self.store.path,Path(self.temp.name)/'corrupt.sqlite3',allow_missing_photos=True)

    def test_history_only_missing_original_is_reported_and_not_removed(self):
        obj,refs=self.object_with_photos();old_version=obj['version']
        self.store.mutate('Author','update',obj['id'],version=old_version,data={**obj,'photos':[],'main_photo':None})
        (self.store.media_dir/(refs[0]['id']+'.jpg')).unlink()
        with self.assertLogs(level='WARNING'):self.assertTrue(self.backup.run_due(self.now))
        self.assertEqual(self.backup.status()['missing_photos'],1)
        with closing(sqlite3.connect(self.partials()[0])) as db:
            old=json.loads(db.execute('SELECT payload FROM revisions WHERE object_id=? AND version=?',(obj['id'],old_version)).fetchone()[0])
            self.assertEqual(old['photos'],obj['photos'])

    def test_manual_backups_stay_strict_and_cli_restore_opt_in_is_explicit(self):
        obj,refs=self.object_with_photos();(self.store.media_dir/(refs[0]['id']+'.jpg')).unlink()
        output=Path(self.temp.name)/'manual.sqlite3'
        with self.assertRaisesRegex(ValueError,'Referenced photo is missing'):make_backup(self.store.path,output)
        self.assertFalse(output.exists())
        command=[sys.executable,'scripts/backup.py','--data',str(self.store.path),'--output',str(output),'--allow-missing-photos']
        result=subprocess.run(command,capture_output=True,text=True,check=True);self.assertFalse(json.loads(result.stdout)['complete'])
        target=Path(self.temp.name)/'cli-restored/db.sqlite3'
        command=[sys.executable,'scripts/restore.py',str(output),'--data',str(target)]
        rejected=subprocess.run(command,capture_output=True,text=True);self.assertNotEqual(rejected.returncode,0);self.assertFalse(target.exists())
        accepted=subprocess.run(command+['--allow-missing-photos'],capture_output=True,text=True,check=True)
        self.assertFalse(json.loads(accepted.stdout)['complete']);self.assertEqual(Store(target).get(obj['id'])['photos'],obj['photos'])

    def test_manifest_cannot_hide_unlisted_or_overlapping_references(self):
        for manifest in [{'images':[]}, {'images':['a.jpg'],'missing_images':['a.jpg']}, {'images':[],'missing_images':['a.jpg'],'complete':True}]:
            with self.assertRaises(ValueError):manifest_photo_lists(manifest,['a'])


class MissingOriginalHTTPTests(unittest.TestCase):
    setUp=account_helpers.AccountsTests.setUp
    tearDown=account_helpers.AccountsTests.tearDown
    req=account_helpers.AccountsTests.req
    login=account_helpers.AccountsTests.login

    def test_admin_sees_counts_and_complete_vs_partial_timestamps_without_photo_ids(self):
        import io
        from PIL import Image
        from photos import upload_photo
        out=io.BytesIO();Image.new('RGB',(50,50),'red').save(out,'PNG')
        photo=upload_photo(self.store,out.getvalue(),'admin')
        self.store.mutate('admin','create',data={**self.store.list_objects()[0],'external_id':'','photos':[{'id':photo['id'],'caption':''}],'main_photo':photo['id']})
        (self.store.media_dir/(photo['id']+'.jpg')).unlink();self.server.backups=RollingBackup(self.store)
        with self.assertLogs(level='WARNING'):self.server.backups.run_due()
        admin,_=self.login();status,body,_=self.req('GET','/api/admin/backups',cookie=admin)
        self.assertEqual(status,200);self.assertEqual(body['missing_photos'],1);self.assertIsNone(body['last_success'])
        self.assertTrue(body['last_snapshot']);self.assertIsNone(body['error']);self.assertIn('Copy the original images folder',body['warning'])
        self.assertNotIn(photo['id'],json.dumps(body))
        editor,_=self.login('editor');self.assertEqual(self.req('GET','/api/admin/backups',cookie=editor)[0],403)
