'use strict';
let badgesVisible=true,photoViewer=null;
try{badgesVisible=localStorage.getItem('freia-badges')!=='false';}catch{}
const workspaceBounds=()=>state.config?.workspace_bounds||[-720,-720,(state.config?.width||1440)+720,(state.config?.height||720)+720];
inPlan=function(p){const b=workspaceBounds();return p.every(Number.isFinite)&&p[0]>=b[0]&&p[1]>=b[1]&&p[0]<=b[2]&&p[1]<=b[3];};
clamp=function(p){const b=workspaceBounds();return [Math.max(b[0],Math.min(b[2],p[0])),Math.max(b[1],Math.min(b[3],p[1]))];};
geometryValid=function(g){return g.points.every(inPlan)&&geometryBounds(g).every(Number.isFinite)&&(()=>{const b=geometryBounds(g),w=workspaceBounds();return b[0]>=w[0]&&b[1]>=w[1]&&b[2]<=w[2]&&b[3]<=w[3];})();};
const navigation12=navigationBounds;navigationBounds=function(){const b=navigation12();return [b[0]-80,b[1]-80,b[2]+80,b[3]+80];};
// Other-floor search hits use the same groups, records and hit handling as normal objects.
visibleObjects=function(){return state.objects.filter(o=>!o.deleted&&state.categories.has(o.category)&&inObjectScope(o)&&(onCurrentFloor(o)||(state.searchAll&&state.query.trim()&&matches(o))));};

function selectableVisibleObjects(){const [x,y,w,h]=state.view;return visibleObjects().filter(o=>matches(o)&&intersectsBox(o,[x,y,x+w,y+h]));}
async function selectAllVisible(e){
 if(!(e.ctrlKey||e.metaKey)||e.key.toLowerCase()!=='a'||e.altKey||e.shiftKey||e.target.closest('input,textarea,select,[contenteditable],dialog')||!e.target.closest('.map-panel'))return;
 e.preventDefault();if(state.setup||state.measure||state.tool||!await settleDraft())return;selection=new Set(selectableVisibleObjects().map(o=>o.id));state.selected=null;selectionChanged();
}
const select12=selectObject;selectObject=async function(o,centre=false){const ghost=!onCurrentFloor(o);return select12(o,ghost?false:centre);};
const status12=statusMarker;statusMarker=function(o,u){if(!badgesVisible)return null;const n=status12(o,u);if(n){n.setAttribute('pointer-events','all');n.querySelector('title').textContent=o.title+' — '+statusName(o.status);}return n;};
function permissionMarker(o,u){
 if(!badgesVisible||!o.permission_required)return null;
 const p=decorationLayout(o,u).badge,shift=['warning','out-of-order'].includes(o.status)?-22:0;
 const n=svgEl('g',{class:'permission-marker',transform:`translate(${p[0]+shift*u} ${p[1]}) scale(${u})`,'pointer-events':'all',role:'img','aria-label':'Unauthorized access not permitted'}),title=svgEl('title');title.textContent=o.title+' — Unauthorized access not permitted';
 n.append(title,svgEl('circle',{cx:9,cy:9,r:8.5,fill:'white'}),svgEl('circle',{cx:9,cy:9,r:6.9,fill:'none',stroke:'#d00000','stroke-width':2.2}),svgEl('path',{d:'M4.12 4.12L13.88 13.88',fill:'none',stroke:'#d00000','stroke-width':2.2,'stroke-linecap':'butt'}));return n;
}
const badgeLabels={
 restricted:'Unauthorized access not permitted',
 warning:'Warning',
 'out-of-order':'Out of order',
 private:'Private: visible only to you'
};
function compactBadgeStates(o){
 const states=isPrivate(o)?['private']:[];
 if(badgesVisible){
  if(o.permission_required)states.push('restricted');
  if(o.status==='warning'||o.status==='out-of-order')states.push(o.status);
 }
 return states;
}
function compactBadgePlacement(o,u){
 if(o.geometry.type==='line'){
  const points=o.geometry.points,floors=lineFloors(o.geometry,o.floor_id);
  const floor=floors.includes(state.floor)?state.floor:(o.floor_id||'ground');
  let segment=null;
  for(const [i,id] of floors.entries()){
   if(id!==floor)continue;
   const a=points[i],b=points[i+1],dx=b[0]-a[0],dy=b[1]-a[1],length=Math.hypot(dx,dy);
   if(length>(segment?.length||0))segment={a,b,dx,dy,length};
  }
  if(segment){
   const {a,b,dx,dy}=segment;
   return {x:(a[0]+b[0])/2,y:(a[1]+b[1])/2,left:dx*dy<0};
  }
 }
 const [x,y]=routeLabelPoint(o);
 if(o.geometry.type==='point'){
  const offset=(pointSymbols?14.75:5)*u/Math.SQRT2;
  return {x:x-offset,y:y-offset,left:true};
 }
 if(o.geometry.type==='rectangle'){
  const width=Math.abs(o.geometry.points[1][0]-o.geometry.points[0][0]);
  return {x:x+Math.min(width/2,10*u),y,left:true};
 }
 return {x,y,left:true};
}
function compactBadgeGlyph(kind,x){
 const glyph=svgEl('g',{class:'compact-badge-glyph '+kind,transform:`translate(${x} 0) scale(1.45)`});
 const title=svgEl('title');title.textContent=badgeLabels[kind];glyph.append(title);
 if(kind==='restricted'){
  glyph.append(svgEl('circle',{r:4}),svgEl('path',{d:'M-2.8 -2.8L2.8 2.8'}));
 }else if(kind==='private'){
  glyph.append(svgEl('rect',{x:-3.5,y:-.5,width:7,height:5,rx:1}),svgEl('path',{d:'M-2.1 -.5V-2.1a2.1 2.1 0 0 1 4.2 0V-.5'}));
 }else{
  glyph.append(svgEl('path',{d:'M0 -3V.5 M0 3v.1'}));
 }
 return glyph;
}
function compactObjectBadge(o,states,left,draft){
 const label=states.map(kind=>badgeLabels[kind]).join(' · ');
 const badge=svgEl('g',{
  class:'compact-badge',
  role:draft?'img':'button',
  'aria-label':o.title+' — '+label,
  'pointer-events':draft?'none':'all'
 });
 const title=svgEl('title');title.textContent=label;
 badge.append(title,svgEl('circle',{class:'compact-badge-hit',r:11,fill:'transparent'}));
 const track=svgEl('g',{class:'compact-badge-track'});
 badge.style.setProperty('--badge-color',category(o.category).color);
 const span=(states.length-1)*17;
 const direction=left?-1:1;
 const surface=svgEl('rect',{
  class:'compact-badge-surface'+(states.length===1?' single':left?' expands-left':''),
  x:(left?-span:0)-8,y:-8,width:span+16,height:16,rx:8,'vector-effect':'non-scaling-stroke'
 });
 const restSpan=(states.length-1)*8;
 surface.style.setProperty('--badge-rest-scale',String(states.length===1?10/16:(restSpan+16)/(span+16)));
 track.append(surface);
 const positionedStates=left?[...states].reverse():states;
 for(const [i,kind] of positionedStates.entries()){
  track.append(svgEl('circle',{class:'compact-badge-dot '+kind,cx:i*8*direction,r:2.25}),
   compactBadgeGlyph(kind,i*17*direction));
 }
 badge.append(track);
 if(!draft){
  badge.setAttribute('tabindex','0');
  badge.addEventListener('keydown',async event=>{
   if(!['Enter',' '].includes(event.key)||state.busy||state.measure||state.tool||state.setup)return;
   event.preventDefault();event.stopPropagation();
   const current=state.objects.find(record=>record.id===o.id);
   if(!current)return;
   if(selectMode||event.ctrlKey||event.metaKey)await toggleSelection(current);
   else await selectObject(current);
   state.mapNodes.get(o.id)?.compactBadge?.focus({preventScroll:true});
  });
 }
 return badge;
}
function updateCompactBadge(node,o,u,draft=false){
 const states=compactBadgeStates(o);
 if(!states.length){node.compactBadge?.remove();node.compactBadge=null;return;}
 const {x,y,left}=compactBadgePlacement(o,u);
 const key=JSON.stringify([states,o.title,left]);
 if(!node.compactBadge||key!==node.compactBadgeKey){
  const focused=node.compactBadge&&document.activeElement===node.compactBadge;
  node.compactBadge?.remove();
  node.compactBadge=compactObjectBadge(o,states,left,draft);
  node.compactBadgeKey=key;
  node.group.append(node.compactBadge);
  if(focused)node.compactBadge.focus({preventScroll:true});
 }
 node.compactBadge.classList.toggle('compact-badge-open',draft||o.id===state.selected);
 node.compactBadge.setAttribute('transform',`translate(${x} ${y}) scale(${u})`);
}
const map12=renderMap;renderMap=function(...args){
 const previous=state.lastScale;map12(...args);if(!state.config||(args[0]===false&&previous===state.lastScale))return;const u=screenUnit(),byId=new Map(state.objects.map(o=>[o.id,o]));
 for(const [id,node] of state.mapNodes){const o=byId.get(id),ghost=!onCurrentFloor(o);node.group.classList.toggle('other-floor',ghost);const disc=node.geometry.querySelector('.point-disc');if(disc)disc.setAttribute('stroke',ghost?category(o.category).color:'white');node.group.querySelector('.floor-indicator')?.remove();
  updateCompactBadge(node,o,u);
  if(ghost){const p=routeLabelPoint(o),g=svgEl('g',{class:'floor-indicator',transform:`translate(${p[0]+16*u} ${p[1]+18*u}) scale(${u})`,'pointer-events':'all'}),title=svgEl('title');title.textContent=o.title+' — '+floorName(o.floor_id)+' (other floor)';const t=svgEl('text',{x:9,y:12,'text-anchor':'middle',fill:'white','font-size':10});t.textContent=o.floor_id==='upper'?'↑':'↓';g.append(title,svgEl('rect',{width:18,height:16,rx:3,fill:'#536883'}),t);node.group.append(g);}
 }
 if(state.draft&&onCurrentFloor(state.draft))updateCompactBadge({group:$('#draft-layer')},state.draft,u,true);
};
const print12=printMap;printMap=function(f,objects,area,numbers){const svg=print12(f,objects,area,numbers),old=state.floor,u=printBounds(f,objects,area)[2]/900;state.floor=f.id;try{for(const o of objects){const n=permissionMarker(o,u);if(n)svg.append(n);}}finally{state.floor=old;}return svg;};
const collect12=collectDraft;collectDraft=function(){return {...collect12(),permission_required:Boolean($('input[name=permission_required]',$('#editor-form'))?.checked)};};
function panelGroup(title,nodes,open=false){const g=el('details',{class:'property-group'},el('summary',{},title));g.open=open;for(const n of nodes.filter(Boolean))g.append(n);return g;}
const propertyRowLimit=30;
let propertyRowNumber=0;
function propertyRowIssues(label,value,key){
 let labelIssue='',valueIssue='';
 if(!label)labelIssue='Enter a label.';
 else if([...label].length>160)labelIssue='Use up to 160 characters.';
 if(!value)valueIssue=key==='url'?'Enter an address.':'Enter a value.';
 else if([...value].length>2000)valueIssue='Use up to 2000 characters.';
 else if(key==='url'&&(/[\x00-\x1f\\]/.test(value)||
         !(/^(?:https?:\/\/[^/?#\s]+(?=[/?#]|$)|\/(?!\/))/i.test(value)))){
  valueIssue='Use an http://, https://, or /path address.';
 }
 return [labelIssue,valueIssue];
}
function collectPropertyRows(list,name,key){
 if($('.property-paste-input',list).value.trim())throw new Error('Add or clear the pasted '+name+' before saving.');
 const rows=[];
 for(const row of $$('.property-entry',list)){
  const label=$('.property-entry-label',row).value.trim(),value=$('.property-entry-value',row).value.trim();
  if(!label&&!value)continue;
  const issue=propertyRowIssues(label,value,key).find(Boolean);
  if(issue)throw new Error('Check '+name+' row '+(rows.length+1)+'. '+issue);
  rows.push({label,[key]:value});
 }
 return rows;
}
function propertyRowEditor(name,key,records){
 const title=key==='url'?'Related links':'Technical details',item=key==='url'?'link':'detail';
 const rows=el('div',{class:'property-entries'});
 const add=el('button',{type:'button',class:'text-button'},'Add '+item);
 const paste=el('textarea',{class:'property-paste-input',rows:3});
 const pasteError=el('p',{class:'error',role:'status',hidden:true});
 const bulkAdd=el('button',{type:'button',class:'text-button'},'Add pasted rows');
 const limit=el('p',{class:'form-hint',hidden:true},'Up to 30 '+name+' per object.');
 function syncLimit(){
  const full=rows.children.length>=propertyRowLimit;
  add.disabled=full;
  limit.hidden=!full;
 }
 function appendRow(record={},focus=false){
  const number=++propertyRowNumber;
  const label=el('textarea',{class:'property-entry-label',rows:1});
  const value=key==='url'?el('input',{class:'property-entry-value',type:'text',inputmode:'url'}):el('textarea',{class:'property-entry-value',rows:1});
  label.value=record.label||'';
  value.value=record[key]||'';
  const labelError=el('span',{id:'property-label-error-'+number,class:'error',hidden:true});
  const valueError=el('span',{id:'property-value-error-'+number,class:'error',hidden:true});
  function showIssues(){
   const a=label.value.trim(),b=value.value.trim();
   const [labelIssue,valueIssue]=a||b?propertyRowIssues(a,b,key):['',''];
   for(const [input,error,issue] of [[label,labelError,labelIssue],[value,valueError,valueIssue]]){
    input.setCustomValidity(issue);
    input.setAttribute('aria-invalid',String(Boolean(issue)));
    error.textContent=issue;
    error.hidden=!issue;
   }
  }
  for(const [input,error] of [[label,labelError],[value,valueError]]){
   input.setAttribute('aria-describedby',error.id);
   input.addEventListener('blur',showIssues);
   input.addEventListener('input',()=>{if(!labelError.hidden||!valueError.hidden)showIssues();});
  }
  const remove=el('button',{type:'button',class:'text-button',onclick:()=>{
   const next=row.nextElementSibling||row.previousElementSibling;
   row.remove();syncLimit();updateDirty();
   (next?.querySelector('.property-entry-label')||add).focus();
  }},'Remove');
  const row=el('div',{class:'property-entry'},
   el('label',{},'Label',label,labelError),
   el('label',{},key==='url'?'Address':'Value',value,valueError),remove);
  rows.append(row);
  if(focus)label.focus();
 }
 for(const record of records)appendRow(record);
 syncLimit();
 add.onclick=()=>{appendRow({},true);syncLimit();};
 paste.addEventListener('input',()=>{pasteError.hidden=true;});
 bulkAdd.onclick=()=>{
  const lines=paste.value.split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
  const additions=[];
  try{
   if(!lines.length)throw new Error('Paste at least one row.');
   if(rows.children.length+lines.length>propertyRowLimit)throw new Error('Use up to 30 '+name+' per object.');
   for(const [i,line] of lines.entries()){
    const split=line.indexOf('|');
    if(split<0)throw new Error('Line '+(i+1)+' needs a | between the two fields.');
    const label=line.slice(0,split).trim(),value=line.slice(split+1).trim();
    const issue=propertyRowIssues(label,value,key).find(Boolean);
    if(issue)throw new Error('Line '+(i+1)+'. '+issue);
    additions.push({label,[key]:value});
   }
  }catch(error){pasteError.textContent=error.message;pasteError.hidden=false;return;}
  additions.forEach((record,i)=>appendRow(record,i===0));
  paste.value='';pasteError.hidden=true;bulk.open=false;
  syncLimit();updateDirty();
 };
 const bulk=el('details',{class:'property-paste'},el('summary',{},'Paste multiple '+name),
  labelField(key==='url'?'One label | address per line':'One label | value per line',paste),pasteError,bulkAdd);
 return el('section',{class:'property-row-editor',id:'property-rows-'+name},el('h4',{},title),rows,add,limit,bulk);
}
function fieldLabel(form,name){const input=form.querySelector('input[name='+name+'],textarea[name='+name+'],select[name='+name+']');let p=input?.parentNode;while(p&&p!==form&&p.tagName.toLowerCase()!=='label')p=p.parentNode;return p===form?null:p;}
const editor12=renderEditor;renderEditor=function(){
 editor12();const form=$('#editor-form'),d=state.draft,flag=el('input',{name:'permission_required',type:'checkbox',onchange:()=>{d.permission_required=flag.checked;renderMap();updateDirty();}});flag.checked=Boolean(d.permission_required);
 const overview=el('section',{class:'property-overview'},el('h3',{},'Overview'));
 const icon=form.querySelector('.icon-picker')?.parentNode;if(icon)overview.append(icon);
 for(const name of ['title','category','status']){const n=fieldLabel(form,name);if(n)overview.append(n);}
 overview.append(el('label',{class:'inline-check permission-control'},flag,'Unauthorized access not permitted'));
 const description=fieldLabel(form,'description');if(description)overview.append(description);
 fieldLabel(form,'details')?.remove();
 fieldLabel(form,'links')?.remove();
 const photos=panelGroup('Photos · '+(d.photos||[]).length,[$('#draft-photos')],true);
 const technical=panelGroup('Technical information',[propertyRowEditor('details','value',d.details||[]),fieldLabel(form,'tags')]);
 const documents=panelGroup('Documents and links · '+((d.documents||[]).length+(d.links||[]).length),
  [$('#draft-documents'),propertyRowEditor('links','url',d.links||[])]);
 const position=panelGroup('Position and geometry',[fieldLabel(form,'floor_id'),form.querySelector('.line-sections'),form.querySelector('.geometry-editor')]);
 const advanced=position.querySelector('.geometry-editor');if(advanced){for(const child of [...advanced.children])if(child.tagName.toLowerCase()!=='summary')position.append(child);advanced.remove();}
 const record=panelGroup('Record information',[fieldLabel(form,'external_id'),el('p',{class:'muted'},d.id?'Revision '+d.version+' · '+d.updated_by:'New object')]);
 const actions=form.querySelector('.editor-actions');form.append(overview,photos,technical,documents,position,record,$('#form-error'),$('#conflict-box'),actions);
 // Invalid fields expand their containing sections before the browser focuses them.
 form.addEventListener('invalid',e=>{for(let p=e.target.parentNode;p&&p!==form;p=p.parentNode)if(p.tagName.toLowerCase()==='details')p.open=true;},true);
 updateDirty();
};
const details12=renderDetails;renderDetails=function(){
 details12();if(state.draft||selection.size)return;const o=selectedObject(),body=$('.detail-body');if(!o||!body)return;
 if(!o.status||o.status==='working')body.querySelector('.operational-status')?.remove();
 const overview=el('section',{class:'property-overview'}),photos=body.querySelector('.photo-section'),meta=body.querySelector('.detail-meta'),actions=meta?.querySelector('.detail-actions');if(actions)actions.remove();
 const status=body.querySelector('.operational-status');
 if(status)overview.append(status);
 if(o.permission_required)overview.append(el('p',{class:'restricted-status'},'Unauthorized access not permitted'));
 for(const n of [...body.children])if(n.classList.contains('description')||n.classList.contains('route-legend'))overview.append(n);
 const tech=[],docs=[];for(const n of [...body.children]){if(n===photos||n===meta)continue;if(n.classList.contains('document-section')||n.classList.contains('link-card')||(n.tagName.toLowerCase()==='h3'&&n.textContent.toLowerCase().includes('links')))docs.push(n);else tech.push(n);}
 body.replaceChildren(overview);if(photos)body.append(panelGroup('Photos · '+o.photos.length,[photos],true));if(tech.length)body.append(panelGroup('Technical information',tech));if(docs.length)body.append(panelGroup('Documents and links · '+((o.documents||[]).length+(o.links||[]).length),docs));
 if(actions){actions.classList.add('property-actions');body.append(actions);}
};
function orderedPhotos(o){return [...(o.photos||[])].sort((a,b)=>(b.id===o.main_photo)-(a.id===o.main_photo));}
function photoGallery(o,editing){
 const photos=orderedPhotos(o),wrap=el('section',{class:'photo-section'});if(!photos.length&&!editing)return wrap;
 if(photos.length){const first=photos[0];wrap.append(el('button',{type:'button',class:'photo-main',onclick:()=>openGallery(o,0)},el('img',{src:'/media/'+first.id+'.jpg',alt:first.caption||'Main identification photo',loading:'lazy'})));}
 const grid=el('div',{class:'photo-grid'+(editing?' photo-grid-editing':'')});photos.forEach((p,i)=>{const card=el('div',{class:'photo-card'},el('button',{type:'button',class:'photo-open',title:p.caption||'Identification photo '+(i+1),onclick:()=>openGallery(o,i)},el('img',{src:'/media/'+p.id+'.thumb.jpg',alt:p.caption||'Identification photo '+(i+1),loading:'lazy'})));
  if(editing){const caption=el('input',{value:p.caption||'',maxlength:300,'aria-label':'Photo caption',oninput:()=>{p.caption=caption.value;updateDirty();}});card.append(caption,el('div',{class:'photo-actions'},el('button',{type:'button',class:'text-button',onclick:()=>{o.main_photo=p.id;renderDraftPhotos();updateDirty();}},o.main_photo===p.id?'Main':'Make main'),el('button',{type:'button',class:'text-button',onclick:()=>{o.photos=o.photos.filter(x=>x.id!==p.id);if(o.main_photo===p.id)o.main_photo=o.photos[0]?.id||null;renderDraftPhotos();updateDirty();}},'Remove')));}else card.append(el('small',{},p.caption||''));grid.append(card);});wrap.append(grid);
 if(editing){const file=el('input',{type:'file',accept:'image/jpeg,image/png',multiple:true,onchange:()=>uploadDraftPhotos(file.files)});wrap.append(el('label',{class:'photo-upload'},'Add photos',file),el('p',{class:'form-hint'},'Up to 20 JPEG/PNG photos; 12 MB each.'))}return wrap;
}
const photos12=renderDraftPhotos;renderDraftPhotos=function(){photos12();const parent=$('#draft-photos')?.parentNode;if(state.draft&&parent?.tagName.toLowerCase()==='details')parent.querySelector('summary').textContent='Photos · '+state.draft.photos.length;};
function openGallery(o,index){photoViewer={photos:orderedPhotos(o),index,viewer:accountViewer()};showGalleryPhoto();if(!$('#photo-dialog').open)$('#photo-dialog').showModal();}
function showGalleryPhoto(){if(!photoViewer||photoViewer.viewer!==accountViewer()){photoViewer=null;$('#photo-dialog').close();return;}const p=photoViewer.photos[photoViewer.index];if(!p)return;$('#photo-full').src='/media/'+p.id+'.jpg';$('#photo-full').alt=p.caption||'Identification photo';$('#photo-caption').textContent=p.caption||'';$('#photo-counter').textContent=(photoViewer.index+1)+' / '+photoViewer.photos.length;$('#photo-prev').disabled=photoViewer.index===0;$('#photo-next').disabled=photoViewer.index===photoViewer.photos.length-1;}
function moveGallery(delta){if(!photoViewer)return;photoViewer.index=Math.max(0,Math.min(photoViewer.photos.length-1,photoViewer.index+delta));showGalleryPhoto();}
const identity12=renderIdentity;renderIdentity=function(){const before=lastPrivateViewer;identity12();if(before!==lastPrivateViewer){photoViewer=null;$('#photo-counter')?.replaceChildren();}};
function backupStatusText(result){
 if(!result.enabled)return 'Automatic backups are not running.';
 const latest=result.last_snapshot||result.last_success;
 const lines=[latest?'Latest database snapshot: '+date(latest):'Waiting for the first automatic backup.'];
 lines.push(result.last_success?'Last complete backup: '+date(result.last_success):'No complete backup yet.');
 if(result.running)lines.push('Backup in progress.');
 if(result.warning)lines.push(result.warning);
 if(result.error)lines.push(result.error);
 lines.push('Daily snapshots are refreshed hourly while the server runs. Incomplete snapshots are saved separately; existing complete backups are protected.');
 return lines.join('\n');
}
async function refreshBackupStatus(){
 const panel=$('#backup-status');if(!panel)return;
 panel.hidden=!state.session?.is_admin;if(panel.hidden){panel.replaceChildren();return;}
 panel.textContent='Checking automatic backups…';
 try{const result=await api('/admin/backups');if(!state.session?.is_admin){panel.hidden=true;panel.replaceChildren();return;}
 panel.textContent=backupStatusText(result);panel.classList.toggle('backup-warning',Boolean(result.warning||result.error));
 }catch(e){panel.textContent=e.message;}
}
const backupIdentity=renderIdentity;renderIdentity=function(){
 backupIdentity();
 const admin=Boolean(state.session?.is_admin),button=$('#backup-settings-btn'),status=$('#backup-status');
 if(button)button.hidden=!admin;
 if(status&&!admin){status.hidden=true;status.replaceChildren();}
};
function prepareDialogLayout(dialog){
 if(dialog.classList.contains('scroll-dialog'))return;
 let header=[...dialog.children].find(n=>n.classList.contains('dialog-heading'));
 if(!header&&dialog.id==='photo-dialog'){
  header=el('div',{class:'dialog-heading'},el('h2',{},'Photo ',el('span',{id:'photo-counter',class:'photo-counter','aria-live':'polite'})),$('#photo-close'));
 }else if(!header&&dialog.id==='selected-export-dialog'){
  header=el('div',{class:'dialog-heading'},dialog.querySelector('h2'),el('button',{type:'button',class:'icon-button','aria-label':'Close selected export',onclick:()=>$('#selected-export-dialog').close()},'×'));
 }
 // Login/password forms and decision popovers retain their original controls.
 if(!header)return;
 const body=el('div',{class:'dialog-scroll-body'});
 const footer=[...dialog.children].find(n=>n.classList.contains('dialog-footer'));
 for(const child of [...dialog.childNodes])if(child!==header&&child!==footer)body.append(child);
 dialog.replaceChildren(header,body,...(footer?[footer]:[]));dialog.classList.add('scroll-dialog');
}
function preparePhotoViewer(){
 const dialog=$('#photo-dialog');if(dialog.querySelector('.photo-stage'))return;
 const previous=el('button',{id:'photo-prev',class:'photo-nav',type:'button','aria-label':'Previous photo',title:'Previous photo (Left arrow)',onclick:()=>moveGallery(-1)},'‹');
 const next=el('button',{id:'photo-next',class:'photo-nav',type:'button','aria-label':'Next photo',title:'Next photo (Right arrow)',onclick:()=>moveGallery(1)},'›');
 const stage=el('div',{class:'photo-stage'},previous,el('div',{class:'photo-image-frame'},$('#photo-full')),next);
 dialog.append(stage,$('#photo-caption'));
}
let layerListOpen=false;
function updateLayerList(){
 const sidebar=$('.left-panel'),tree=$('#categories'),toggle=$('#layer-list-toggle');
 if(!sidebar?.clientHeight||!state.config)return;
 const available=sidebar.clientHeight-$('.search-section').offsetHeight-$('.sidebar-footer').offsetHeight;
 const cap=Math.max(72,Math.min(280,Math.floor(available*.42)));
 tree.style.maxHeight=cap+'px';
 const long=tree.scrollHeight>cap;
 const collapsed=long&&!layerListOpen;
 const categories=state.config.categories;
 $('#layer-visibility-count').textContent=categories.filter(c=>state.categories.has(c.id)).length+' of '+categories.length+' visible';
 $('#layers-heading').hidden=long;
 toggle.hidden=!long;
 toggle.setAttribute('aria-expanded',String(!collapsed));
 $('.layer-actions').hidden=collapsed;
 tree.classList.toggle('layer-list-collapsed',collapsed);
}
const renderCategories12=renderCategories;renderCategories=function(){
 const tree=$('#categories'),scrollTop=tree.scrollTop;
 const active=document.activeElement;
 const layerId=tree.contains?.(active)?active.dataset.layerControl:null;
 renderCategories12();
 updateLayerList();
 tree.scrollTop=scrollTop;
 if(layerId){
  const replacement=$$('[data-layer-control]',tree).find(control=>
   control.dataset.layerControl===layerId&&control.tagName===active.tagName);
  replacement?.focus({preventScroll:true});
 }
};
function bindDisclosure(button,panel,onClose,onEscape){
 function setOpen(open){
  panel.hidden=!open;
  button.setAttribute('aria-expanded',String(open));
  if(!open)onClose?.();
 }
 function dismissOutside(event){
  if(!panel.hidden&&!button.contains(event.target)&&!panel.contains(event.target))setOpen(false);
 }
 button.onclick=()=>setOpen(panel.hidden);
 document.addEventListener('pointerdown',dismissOutside);
 document.addEventListener('focusin',dismissOutside);
 document.addEventListener('keydown',event=>{
  if(event.key!=='Escape'||panel.hidden)return;
  event.preventDefault();
  event.stopImmediatePropagation();
  if(onEscape?.())return;
  setOpen(false);
  button.focus();
 },true);
 return setOpen;
}
function bindSettingsMenu(){
 const panel=$('#settings-options'),root=$('#settings-root');
 const inline=()=>window.innerWidth<560;
 let active=null,hoverTimer;
 function positionPage(){
  if(!active)return;
  const {opener,page}=active;
  if(inline())return;
  const menu=panel.getBoundingClientRect(),row=opener.getBoundingClientRect();
  const {width,height}=page.getBoundingClientRect();
  page.classList.toggle('opens-left',menu.right+width>window.innerWidth-8&&menu.left>=width);
  page.style.top=Math.max(0,Math.min(row.top-menu.top-1,window.innerHeight-menu.top-height-8))+'px';
 }
 function closePage(returnFocus=false){
  clearTimeout(hoverTimer);
  if(!active)return false;
  const {opener,page}=active;
  active=null;
  page.hidden=true;
  opener.setAttribute('aria-expanded','false');
  if(returnFocus)opener.focus();
  return true;
 }
 bindDisclosure($('#settings-btn'),panel,()=>closePage(),()=>closePage(true));
 window.addEventListener?.('resize',positionPage);
 for(const opener of $$('[data-settings-page]',root)){
  const page=$('#'+opener.dataset.settingsPage);
  opener.setAttribute('aria-controls',page.id);
  opener.setAttribute('aria-expanded','false');
  function openPage(focus){
   if(active?.opener!==opener){
    closePage();
    active={opener,page};
    page.hidden=false;
    opener.setAttribute('aria-expanded','true');
    positionPage();
    if(page.id==='backup-options')refreshBackupStatus();
   }
   if(focus){
    const inputs=$$('input',page);
    (inputs.find(input=>input.checked)||inputs[0]||page).focus();
   }
  }
  opener.onclick=()=>{
   if(inline()&&active?.opener===opener)closePage(true);
   else openPage(true);
  };
  opener.onkeydown=event=>{
   if(event.key!=='ArrowRight')return;
   event.preventDefault();openPage(true);
  };
  opener.onpointerenter=event=>{
   if(inline()||event.pointerType!=='mouse')return;
   clearTimeout(hoverTimer);
   hoverTimer=setTimeout(()=>openPage(false),100);
  };
  opener.onpointerleave=()=>clearTimeout(hoverTimer);
 }
}
const bind12=bindEvents;bindEvents=function(){
 bind12();
 bindSettingsMenu();
 bindDisclosure($('#view-btn'),$('#view-options'));
 const dataButton=$('#data-btn'),dataOptions=$('#data-options');
 const setDataOpen=bindDisclosure(dataButton,dataOptions);
 dataOptions.addEventListener('click',event=>{
  if(!event.target.closest('button'))return;
  if(dataOptions.contains(document.activeElement))dataButton.focus();
  setDataOpen(false);
 });
 $('#layer-list-toggle').onclick=()=>{layerListOpen=!layerListOpen;updateLayerList();};
 if(typeof ResizeObserver==='function'){
  const observer=new ResizeObserver(updateLayerList);
  for(const node of $$('.left-panel,.search-section,.sidebar-footer'))observer.observe(node);
 }
 const badges=$('#badges-btn');
 badges.checked=badgesVisible;
 badges.onchange=()=>{
  badgesVisible=badges.checked;
  try{localStorage.setItem('freia-badges',String(badgesVisible));}catch{}
  renderMap();
 };
 $('#search-all').checked=state.searchAll;
 document.addEventListener('keydown',selectAllVisible,true);
 $('#search-all').addEventListener('change',()=>renderMap());
 preparePhotoViewer();
 $$('dialog').forEach(prepareDialogLayout);
 $('#photo-dialog').addEventListener('close',()=>{photoViewer=null;});$('#photo-dialog').addEventListener('keydown',e=>{if(e.target.closest('input,textarea'))return;if(e.key==='ArrowLeft'){e.preventDefault();moveGallery(-1);}if(e.key==='ArrowRight'){e.preventDefault();moveGallery(1);}});
};
init();
