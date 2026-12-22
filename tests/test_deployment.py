import hashlib
import json
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from contextlib import closing
from datetime import datetime
from pathlib import Path

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from deployment import ROOT, load_deployment
from rolling_backup import RollingBackup


class DeploymentTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name).resolve()

    def write(self, name, text):
        path = self.root / name
        path.parent.mkdir(parents=True,exist_ok=True)
        path.write_text(text,encoding='utf-8')
        return path

    def test_existing_defaults_without_or_with_shipped_file(self):
        before = load_deployment(root=self.root)
        self.write('deployment.ini',(ROOT / 'deployment.ini').read_text(encoding='utf-8'))
        after = load_deployment(root=self.root)
        self.assertEqual(before.database,self.root / 'data/freia.sqlite3')
        self.assertEqual(before.images,self.root / 'data/images')
        self.assertEqual(before.automatic_backup_dir,self.root / 'data/Backup')
        self.assertEqual(before.manual_backup_dir,self.root / 'backups')
        self.assertEqual((before.host,before.port,before.auth,before.secure_cookie),('127.0.0.1',8000,'demo',False))
        self.assertEqual({k:v for k,v in before.summary().items() if k!='config_files'},
                         {k:v for k,v in after.summary().items() if k!='config_files'})
        self.assertFalse(before.database.exists())

    def test_local_overlay_and_cli_precedence(self):
        self.write('deployment.ini','[server]\nport=8000\n[paths]\ndatabase=data/map.sqlite3\nautomatic_backup_dir=auto\nmanual_backup_dir=manual\n')
        self.write('deployment.local.ini','[server]\nport=8123\nauth=accounts\nsecure_cookie=yes\n[paths]\nmanual_backup_dir=manual-local\n')
        config=load_deployment(root=self.root)
        self.assertEqual((config.port,config.auth,config.secure_cookie),(8123,'accounts',True))
        self.assertEqual(config.automatic_backup_dir,self.root/'auto')
        self.assertEqual(config.manual_backup_dir,self.root/'manual-local')
        cli=load_deployment(root=self.root,host='127.0.0.1',port=8765,auth='demo',secure_cookie=False,
                            database=self.root/'preview/map.sqlite3')
        self.assertEqual((cli.port,cli.auth,cli.secure_cookie),(8765,'demo',False))
        self.assertEqual(cli.automatic_backup_dir,self.root/'preview/Backup')
        self.assertEqual(cli.manual_backup_dir,self.root/'backups')
        same=load_deployment(root=self.root,database=self.root/'data/map.sqlite3')
        self.assertEqual(same.automatic_backup_dir,config.automatic_backup_dir)

    def test_explicit_config_uses_its_own_relative_paths(self):
        self.write('deployment.ini','[server]\nport=8123\n')
        self.write('deployment.local.ini','[server]\nport=8124\n')
        file=self.write('etc/instance.ini','[paths]\ndatabase=../live/map.sqlite3\nautomatic_backup_dir=../snapshots/auto\nmanual_backup_dir=../snapshots/manual\n')
        result=load_deployment(file,root=self.root)
        self.assertEqual(result.port,8000)
        self.assertEqual(result.database,self.root/'live/map.sqlite3')
        self.assertEqual(result.images,self.root/'live/images')
        self.assertEqual(result.automatic_backup_dir,self.root/'snapshots/auto')
        self.assertEqual(result.manual_backup_dir,self.root/'snapshots/manual')
        self.assertEqual(result.config_files,(file,))

    def test_different_database_in_local_config_does_not_inherit_backups(self):
        self.write('deployment.ini','[paths]\ndatabase=data/map.sqlite3\nautomatic_backup_dir=production-auto\nmanual_backup_dir=production-manual\n')
        self.write('deployment.local.ini','[paths]\ndatabase=other/map.sqlite3\n')
        result=load_deployment(root=self.root)
        self.assertEqual(result.automatic_backup_dir,self.root/'other/Backup')
        self.assertEqual(result.manual_backup_dir,self.root/'backups')

    def test_invalid_or_dangerous_settings_fail_without_creating_data(self):
        for text in ('[paths]\ndatabse=typo.sqlite3\n',
                     '[server]\nport=invalid\n',
                     '[server]\nsecure_cookie=maybe\n',
                     '[paths]\ndatabase=\n',
                     '[paths]\ndatabase=static/map.sqlite3\n',
                     '[paths]\nautomatic_backup_dir=data/images\n',
                     '[paths]\nautomatic_backup_dir=data\n',
                     '[paths]\nmanual_backup_dir=data/Backup/manual\n'):
            with self.subTest(text=text):
                path=self.write('bad.ini',text)
                with self.assertRaises(ValueError):
                    load_deployment(path,root=self.root)
        with self.assertRaises(ValueError):
            load_deployment(self.root/'does-not-exist.ini',root=self.root)
        self.assertFalse((self.root/'data').exists())

    def test_server_show_config_and_manual_tools(self):
        file=self.write('instance.ini','[paths]\ndatabase=live/map.sqlite3\nautomatic_backup_dir=snapshots/auto\nmanual_backup_dir=snapshots/manual\n')
        def run(script,*args):
            result=subprocess.run([sys.executable,'-B',str(ROOT/script),'--config',str(file),*map(str,args)],
                                  cwd=self.root,capture_output=True,text=True,check=True)
            return json.loads(result.stdout)
        settings=run('server.py','--show-config','--auth','accounts','--port','8123')
        db=Path(settings['database'])
        self.assertEqual(db,self.root/'live/map.sqlite3')
        self.assertEqual(settings['port'],8123)
        self.assertFalse(settings['database_exists'])
        self.assertFalse(db.exists())
        db.parent.mkdir()
        # A hash-named original is stored beside the live database, not in the
        # configured snapshot directory. Backups preserve its bytes and hash.
        original=b'isolated test photo bytes'
        photo_id=hashlib.sha256(original).hexdigest()
        images=db.parent/'images';images.mkdir()
        photo=images/(photo_id+'.jpg');photo.write_bytes(original)
        with closing(sqlite3.connect(db)) as conn:
            conn.executescript('CREATE TABLE objects(payload TEXT);CREATE TABLE revisions(payload TEXT);')
            conn.execute('CREATE TABLE marker(value TEXT)');conn.execute('INSERT INTO marker VALUES (?)',('test',));conn.commit()
            conn.execute('INSERT INTO objects VALUES (?)',(json.dumps({'photos':[{'id':photo_id}]}),));conn.commit()
        backup=run('scripts/backup.py')
        snapshot=Path(backup['database'])
        self.assertEqual(snapshot.parent,self.root/'snapshots/manual')
        self.assertTrue(backup['complete'])
        self.assertEqual((snapshot.parent/'images'/photo.name).read_bytes(),original)
        # Restore via the same config, after removing only our isolated test DB.
        db.unlink()
        photo.unlink()
        restored=run('scripts/restore.py',snapshot)
        self.assertEqual(Path(restored['database']),db)
        self.assertEqual(photo.read_bytes(),original)
        with closing(sqlite3.connect(db)) as conn:
            self.assertEqual(conn.execute('SELECT value FROM marker').fetchone()[0],'test')
        # Rolling backup honours the selected directory; it retains its own pool.
        class TestStore:
            path=db
            def connect(self): return sqlite3.connect(self.path)
        rolling=RollingBackup(TestStore(),directory=settings['automatic_backup_dir'])
        self.assertTrue(rolling.run_due(datetime.now().astimezone()))
        self.assertEqual(rolling.latest_path.parent,self.root/'snapshots/auto')
        self.assertEqual((rolling.directory/'images'/photo.name).read_bytes(),original)
        self.assertFalse((db.parent/'Backup').exists())


if __name__=='__main__':
    unittest.main()
