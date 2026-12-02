#!/usr/bin/env python3
"""Restore a database snapshot and its referenced photos. Stop the server first."""
import argparse,json,sys
from pathlib import Path
root=Path(__file__).resolve().parents[1];sys.path.insert(0,str(root))
from backup_support import restore_backup
p=argparse.ArgumentParser(description=__doc__)
p.add_argument('snapshot',type=Path)
p.add_argument('--data',type=Path,default=root/'data/freia.sqlite3')
p.add_argument('--allow-missing-photos',action='store_true',help='Explicitly accept photos recorded as unavailable in an incomplete snapshot.')
a=p.parse_args()
try:result=restore_backup(a.snapshot,a.data,allow_missing_photos=a.allow_missing_photos)
except (ValueError,OSError) as e:p.error(str(e))
print(json.dumps(result,indent=2))
