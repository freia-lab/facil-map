#!/usr/bin/env python3
"""Restore a database snapshot and its referenced photos. Stop the server first."""
import argparse,json,sys
from pathlib import Path
root=Path(__file__).resolve().parents[1];sys.path.insert(0,str(root))
from backup_support import restore_backup
from deployment import load_deployment
p=argparse.ArgumentParser(description=__doc__)
p.add_argument('snapshot',type=Path)
p.add_argument('--config',type=Path,help='Use a deployment INI file instead of the default/local files.')
p.add_argument('--data',type=Path,help='Override configured database path.')
p.add_argument('--allow-missing-photos',action='store_true',help='Explicitly accept photos recorded as unavailable in an incomplete snapshot.')
a=p.parse_args()
try:
    deployment=load_deployment(a.config,database=a.data)
    result=restore_backup(a.snapshot,deployment.database,allow_missing_photos=a.allow_missing_photos)
except (ValueError,OSError) as e:p.error(str(e))
print(json.dumps(result,indent=2))
