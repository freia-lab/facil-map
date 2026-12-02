"""Consistent database snapshots with a shared immutable image pool."""
from contextlib import closing
import hashlib
import json
import os
from pathlib import Path
import shutil
import sqlite3
import tempfile


def referenced_photos(db):
    ids=set()
    for table in ('objects','revisions'):
        for (raw,) in db.execute('SELECT payload FROM '+table):
            for p in json.loads(raw).get('photos',[]):ids.add(p['id'])
    return sorted(ids)


def manifest_photo_lists(manifest, ids):
    """Check that each referenced original is present or explicitly unavailable."""
    if not isinstance(manifest,dict):
        raise ValueError('Invalid backup photo manifest.')
    available = manifest.get('images')
    missing = manifest.get('missing_images', [])
    if not isinstance(available, list) or not isinstance(missing, list):
        raise ValueError('Invalid backup photo manifest.')
    if any(not isinstance(v,str) for v in available+missing):
        raise ValueError('Invalid backup photo filename.')
    expected = {pid+'.jpg' for pid in ids}
    if (len(set(available)) != len(available) or len(set(missing)) != len(missing)
            or set(available) & set(missing) or set(available+missing) != expected):
        raise ValueError('Backup manifest does not account for all photo references.')
    if manifest.get('complete', not missing) != (not missing):
        raise ValueError('Backup completeness marker is inconsistent.')
    source_missing = manifest.get('source_missing_images', [])
    if not isinstance(source_missing,list) or any(not isinstance(v,str) or v not in expected for v in source_missing):
        raise ValueError('Invalid missing-source photo list.')
    return available, missing


def make_backup(source_path,output,image_store=None,*,allow_missing_photos=False):
    source_path,output=Path(source_path).resolve(),Path(output).resolve()
    if not source_path.is_file():raise ValueError('Database does not exist.')
    if output.exists():raise ValueError('Backup output already exists.')
    pool=Path(image_store).resolve() if image_store else output.parent/'images'
    output.parent.mkdir(parents=True,exist_ok=True);pool.mkdir(parents=True,exist_ok=True)
    with closing(sqlite3.connect(source_path.as_uri()+'?mode=ro',uri=True)) as source,closing(sqlite3.connect(output)) as target:
        source.backup(target)
        # A manual snapshot must never inherit an old embedded daily manifest.
        target.execute('DROP TABLE IF EXISTS freia_backup_manifest')
        target.commit()
        ids=referenced_photos(target)
    copied=0;files=[];missing=[];source_missing=[]
    try:
        for pid in ids:
            filename=pid+'.jpg';source=source_path.parent/'images'/filename;dest=pool/filename
            absent = not source.is_file()
            if absent:source_missing.append(filename)
            if dest.exists():
                if hashlib.sha256(dest.read_bytes()).hexdigest()!=pid:raise ValueError('Backup image is corrupt: '+pid)
            else:
                if absent:
                    if not allow_missing_photos:raise ValueError('Referenced photo is missing: '+pid)
                    missing.append(filename);continue
                if hashlib.sha256(source.read_bytes()).hexdigest()!=pid:raise ValueError('Source photo is corrupt: '+pid)
                with tempfile.NamedTemporaryFile(dir=pool,delete=False) as temp:
                    with source.open('rb') as inp:shutil.copyfileobj(inp,temp)
                    temporary=Path(temp.name)
                temporary.replace(dest);copied+=1
            files.append(filename)
        manifest={'schema_version':1,'database':output.name,'database_sha256':hashlib.sha256(output.read_bytes()).hexdigest(),
                  'image_store':os.path.relpath(pool,output.parent),'images':files,
                  'missing_images':missing,'source_missing_images':source_missing,'complete':not missing,
                  'retention':'Keep every listed image while retaining this snapshot. Thumbnails are regenerated.'}
        output.with_suffix(output.suffix+'.manifest.json').write_text(json.dumps(manifest,indent=2),encoding='utf-8')
    except Exception:
        output.unlink(missing_ok=True);raise
    return {'database':str(output),'manifest':str(output.with_suffix(output.suffix+'.manifest.json')),'referenced_images':len(ids),'new_images_copied':copied,'complete':not missing,'missing_images':missing,'source_missing_images':source_missing}


def restore_backup(snapshot,target_path,*,allow_missing_photos=False):
    snapshot,target=Path(snapshot).resolve(),Path(target_path).resolve()
    if not snapshot.is_file():raise ValueError('Snapshot does not exist.')
    with closing(sqlite3.connect(snapshot.as_uri()+'?mode=ro',uri=True)) as db:
        if db.execute('PRAGMA integrity_check').fetchone()[0]!='ok':raise ValueError('Snapshot failed SQLite integrity check.')
        ids=referenced_photos(db)
        from rolling_backup import snapshot_manifest
        embedded=snapshot_manifest(db)
    manifest_path=snapshot.with_suffix(snapshot.suffix+'.manifest.json')
    manifest=embedded or (json.loads(manifest_path.read_text(encoding='utf-8')) if manifest_path.is_file() else None)
    if ids and not manifest:raise ValueError('This snapshot needs its image manifest and image pool.')
    if manifest and not embedded and hashlib.sha256(snapshot.read_bytes()).hexdigest()!=manifest['database_sha256']:raise ValueError('Snapshot does not match its manifest.')
    missing=[]
    if manifest:
        _,missing=manifest_photo_lists(manifest,ids)
    if missing and not allow_missing_photos:
        raise ValueError('This is an incomplete snapshot: '+str(len(missing))+' photo(s) were unavailable when backed up. Restore the originals, or explicitly use --allow-missing-photos to restore without them.')
    sources=[]
    for pid in ids:
        filename=pid+'.jpg'
        if filename in missing:continue
        path=(snapshot.parent/manifest['image_store']/filename).resolve()
        if not path.is_file() or hashlib.sha256(path.read_bytes()).hexdigest()!=pid:raise ValueError('Backup photo missing or corrupt: '+pid)
        sources.append((path,filename))
    # Save the current DB before changing it, even if its own originals are missing.
    previous=None;previous_result=None
    if target.exists():
        from datetime import datetime
        previous=target.with_name(target.stem+'.before-restore-'+datetime.now().strftime('%Y%m%d-%H%M%S-%f')+'.sqlite3')
        previous_result=make_backup(target,previous,allow_missing_photos=True)
    target.parent.mkdir(parents=True,exist_ok=True);media=target.parent/'images';media.mkdir(exist_ok=True)
    for source,filename in sources:
        dest=media/filename
        if not dest.exists():shutil.copy2(source,dest)
        elif hashlib.sha256(dest.read_bytes()).hexdigest()!=filename[:-4]:shutil.copy2(source,dest)
    # Caller stops the app first.
    with tempfile.NamedTemporaryFile(dir=target.parent,delete=False) as temp:
        with snapshot.open('rb') as source:shutil.copyfileobj(source,temp)
        temporary=Path(temp.name)
    temporary.replace(target)
    return {'database':str(target),'images_restored':len(sources),'previous_database_backup':str(previous) if previous else None,
            'complete':not missing,'missing_images':missing,'previous_backup_complete':previous_result['complete'] if previous_result else None}
