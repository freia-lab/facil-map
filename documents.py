"""Immutable downloadable document assets and SVG stroke variants."""
import hashlib,io,re,zipfile,json,gzip
from pathlib import Path
from urllib.parse import quote,parse_qs,urlsplit
import xml.etree.ElementTree as ET
from server import APIError,text_field,ROOT
MAX_SIZE=20*1024*1024
MIMES={'pdf':'application/pdf','txt':'text/plain','csv':'text/csv','docx':'application/vnd.openxmlformats-officedocument.wordprocessingml.document','xlsx':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','pptx':'application/vnd.openxmlformats-officedocument.presentationml.presentation','odt':'application/vnd.oasis.opendocument.text','ods':'application/vnd.oasis.opendocument.spreadsheet','odp':'application/vnd.oasis.opendocument.presentation','doc':'application/msword','xls':'application/vnd.ms-excel','ppt':'application/vnd.ms-powerpoint'}
def validate_refs(items):
 if not isinstance(items,list) or len(items)>20:raise APIError(400,'Use up to 20 documents per object.')
 out=[]
 for d in items:
  if not isinstance(d,dict) or not isinstance(d.get('id'),str) or not re.fullmatch('[a-f0-9]{64}',d['id']):raise APIError(400,'Invalid attachment.')
  name=text_field(d.get('name'),'filename',200,True)
  if any(ord(c)<32 for c in name) or '/' in name or '\\' in name:raise APIError(400,'Use a filename without folders.')
  out.append({'id':d['id'],'name':name,'label':text_field(d.get('label',''),'document label',300)})
 return out

def document_api(h,method,path):
 if path=='/api/documents' and method=='POST':
  session=h.session() if h.server.auth=='accounts' else None
  actor=h.actor()
  try:size=int(h.headers.get('Content-Length','0'))
  except ValueError:raise APIError(400,'Invalid file size.')
  if not 0<size<=MAX_SIZE:raise APIError(413,'Choose a document up to 20 MB.')
  name=parse_qs(urlsplit(h.path).query).get('name',[''])[0];ref=validate_refs([{'id':'0'*64,'name':name}])[0];ext=name.rsplit('.',1)[-1].lower()
  if ext not in MIMES:raise APIError(415,'Choose PDF, Office, OpenDocument, TXT or CSV.')
  raw=h.rfile.read(size)
  if len(raw)!=size:raise APIError(400,'Incomplete upload.')
  valid=True
  if ext=='pdf':valid=raw.startswith(b'%PDF-')
  elif ext in ('txt','csv'):
   try:raw.decode('utf-8-sig');valid=b'\x00' not in raw
   except UnicodeDecodeError:valid=False
  elif ext in ('doc','xls','ppt'):valid=raw.startswith(bytes.fromhex('d0cf11e0a1b11ae1'))
  else:
   try:
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
     names=z.namelist();valid=len(names)<10000 and (('[Content_Types].xml' in names and any(n.startswith({'docx':'word/','xlsx':'xl/','pptx':'ppt/'}.get(ext,'UNUSED/')) for n in names)) if ext in ('docx','xlsx','pptx') else 'mimetype' in names)
   except (zipfile.BadZipFile,ValueError):valid=False
  if not valid:raise APIError(400,'File contents do not match the document type.')
  pid=hashlib.sha256(raw).hexdigest()
  with h.server.store.connect() as db:
   db.execute('BEGIN IMMEDIATE')
   if session is not None:
    from accounts import require_current
    require_current(db,session)
   db.execute('INSERT OR IGNORE INTO documents VALUES (?,?,?)',(pid,MIMES[ext],raw))
   from privacy import grant_asset
   grant_asset(h.server.store,'document',pid,actor,public=h.server.auth!='accounts',db=db)
  h.respond(201,{**ref,'id':pid,'bytes':len(raw)});return True
 match=re.fullmatch('/api/documents/([a-f0-9]{64})',path)
 if match and method=='GET':
  from privacy import require_asset
  require_asset(h,'document',match[1])
  with h.server.store.connect() as db:row=db.execute('SELECT * FROM documents WHERE id=?',(match[1],)).fetchone()
  if not row:raise APIError(404,'Attachment not found.')
  name=parse_qs(urlsplit(h.path).query).get('name',['document'])[0];name=name[:200]
  raw=row['data'];h.send_response(200);h.send_header('Content-Type',row['mime']);h.send_header('Content-Disposition',"attachment; filename=\"document\"; filename*=UTF-8''"+quote(name,safe=''));h.send_header('Content-Length',str(len(raw)));h.send_header('Cache-Control','private, no-store');h.security_headers();h.end_headers();h.wfile.write(raw);return True
 return False

def weighted_plan(h,path):
 weight=parse_qs(urlsplit(h.path).query).get('weight',['default'])[0]
 if weight not in ('thin','thick'):return False
 if path in ('/assets/ground.svg','/assets/upper.svg'):raw=(ROOT/'static'/path.lstrip('/')).read_bytes()
 elif re.fullmatch('/api/plan-assets/[a-f0-9]{64}',path):
  with h.server.store.connect() as db:row=db.execute('SELECT svg FROM map_assets WHERE id=?',(path.rsplit('/',1)[-1],)).fetchone()
  if not row:raise APIError(404,'Plan not found.')
  raw=gzip.decompress(row[0])
 else:return False
 root=ET.fromstring(raw);root_had_width='stroke-width' in root.attrib;factor=.65 if weight=='thin' else 1.6
 if 'stroke-width' not in root.attrib:root.set('stroke-width',str(factor))
 for node in root.iter():
  val=node.get('stroke-width')
  if val is not None and (node is not root or root_had_width):
   try:node.set('stroke-width',str(float(val)*factor))
   except (TypeError,ValueError):pass
 raw=ET.tostring(root,encoding='utf-8');h.send_response(200);h.send_header('Content-Type','image/svg+xml');h.send_header('Content-Length',str(len(raw)));h.send_header('Cache-Control','no-cache');h.security_headers();h.end_headers();h.wfile.write(raw);return True
