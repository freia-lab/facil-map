#!/usr/bin/env python3
"""Back up the database and copy only new referenced images to a shared pool."""
import argparse,json,sys
from pathlib import Path
from datetime import datetime
root=Path(__file__).resolve().parents[1];sys.path.insert(0,str(root))
from backup_support import make_backup
from deployment import load_deployment
p=argparse.ArgumentParser(description=__doc__)
p.add_argument('--config',type=Path,help='Use a deployment INI file instead of the default/local files.')
p.add_argument('--data',type=Path,help='Override configured database path.')
p.add_argument('--output',type=Path)
p.add_argument('--image-store',type=Path,help='Shared backup image pool; defaults to images beside the snapshot.')
p.add_argument('--allow-missing-photos',action='store_true',help='Save an explicitly incomplete snapshot if originals are missing; references are preserved.')
a=p.parse_args()
try:
    deployment=load_deployment(a.config,database=a.data)
    output=a.output or deployment.manual_backup_dir/('freia-'+datetime.now().strftime('%Y%m%d-%H%M%S-%f')+'.sqlite3')
    result=make_backup(deployment.database,output,a.image_store,allow_missing_photos=a.allow_missing_photos)
except (ValueError,OSError) as e:p.error(str(e))
print(json.dumps(result,indent=2))
