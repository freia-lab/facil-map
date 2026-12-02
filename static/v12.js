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
const map12=renderMap;renderMap=function(...args){
 const previous=state.lastScale;map12(...args);if(!state.config||(args[0]===false&&previous===state.lastScale))return;const u=screenUnit(),byId=new Map(state.objects.map(o=>[o.id,o]));
 for(const [id,node] of state.mapNodes){const o=byId.get(id),ghost=!onCurrentFloor(o);node.group.classList.toggle('other-floor',ghost);const disc=node.geometry.querySelector('.point-disc');if(disc)disc.setAttribute('stroke',ghost?category(o.category).color:'white');node.group.querySelector('.floor-indicator')?.remove();node.group.querySelector('.permission-marker')?.remove();
  const permission=permissionMarker(o,u);if(permission)node.group.append(permission);
  const lock=node.group.querySelector('.private-marker');if(lock){lock.setAttribute('pointer-events','all');lock.querySelector('title').textContent=o.title+' — Private: visible only to you';}
  if(ghost){const p=routeLabelPoint(o),g=svgEl('g',{class:'floor-indicator',transform:`translate(${p[0]+16*u} ${p[1]+18*u}) scale(${u})`,'pointer-events':'all'}),title=svgEl('title');title.textContent=o.title+' — '+floorName(o.floor_id)+' (other floor)';const t=svgEl('text',{x:9,y:12,'text-anchor':'middle',fill:'white','font-size':10});t.textContent=o.floor_id==='upper'?'↑':'↓';g.append(title,svgEl('rect',{width:18,height:16,rx:3,fill:'#536883'}),t);node.group.append(g);}
 }
 if(state.draft&&onCurrentFloor(state.draft)){const n=permissionMarker(state.draft,u);if(n)$('#draft-layer').append(n);}
};
const print12=printMap;printMap=function(f,objects,area,numbers){const svg=print12(f,objects,area,numbers),old=state.floor,u=printBounds(f,objects,area)[2]/900;state.floor=f.id;try{for(const o of objects){const n=permissionMarker(o,u);if(n)svg.append(n);}}finally{state.floor=old;}return svg;};
const collect12=collectDraft;collectDraft=function(){return {...collect12(),permission_required:Boolean($('input[name=permission_required]',$('#editor-form'))?.checked)};};
function panelGroup(title,nodes,open=false){const g=el('details',{class:'property-group'},el('summary',{},title));g.open=open;for(const n of nodes.filter(Boolean))g.append(n);return g;}
function fieldLabel(form,name){const input=form.querySelector('input[name='+name+'],textarea[name='+name+'],select[name='+name+']');let p=input?.parentNode;while(p&&p!==form&&p.tagName.toLowerCase()!=='label')p=p.parentNode;return p===form?null:p;}
const editor12=renderEditor;renderEditor=function(){
 editor12();const form=$('#editor-form'),d=state.draft,flag=el('input',{name:'permission_required',type:'checkbox',onchange:()=>{d.permission_required=flag.checked;renderMap();updateDirty();}});flag.checked=Boolean(d.permission_required);
 const overview=el('section',{class:'property-overview'},el('h3',{},'Overview'));
 const icon=form.querySelector('.icon-picker')?.parentNode;if(icon)overview.append(icon);
 for(const name of ['title','category','status','description']){const n=fieldLabel(form,name);if(n)overview.append(n);}
 overview.append(el('label',{class:'inline-check permission-control'},flag,'Unauthorized access not permitted'),el('p',{class:'form-hint'},'Do not handle this object without permission. Independent of working status.'));
 const photos=panelGroup('Photos · '+(d.photos||[]).length,[$('#draft-photos')],true),technical=panelGroup('Technical information',[fieldLabel(form,'details'),fieldLabel(form,'tags')]),documents=panelGroup('Documents and links · '+((d.documents||[]).length+(d.links||[]).length),[$('#draft-documents'),fieldLabel(form,'links')]);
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
 for(const n of [...body.children])if(n.classList.contains('operational-status')||n.classList.contains('description')||n.classList.contains('route-legend'))overview.append(n);
 if(o.permission_required)overview.append(el('p',{class:'permission-notice'},'Unauthorized access not permitted'));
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
const backupIdentity=renderIdentity;renderIdentity=function(){backupIdentity();const n=$('#backup-status');if(n&&!state.session?.is_admin){n.hidden=true;n.replaceChildren();}};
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
 for(const child of [...dialog.childNodes])if(child!==header)body.append(child);
 dialog.replaceChildren(header,body);dialog.classList.add('scroll-dialog');
}
function preparePhotoViewer(){
 const dialog=$('#photo-dialog');if(dialog.querySelector('.photo-stage'))return;
 const previous=el('button',{id:'photo-prev',class:'photo-nav',type:'button','aria-label':'Previous photo',title:'Previous photo (Left arrow)',onclick:()=>moveGallery(-1)},'‹');
 const next=el('button',{id:'photo-next',class:'photo-nav',type:'button','aria-label':'Next photo',title:'Next photo (Right arrow)',onclick:()=>moveGallery(1)},'›');
 const stage=el('div',{class:'photo-stage'},previous,el('div',{class:'photo-image-frame'},$('#photo-full')),next);
 dialog.append(stage,$('#photo-caption'));
}
const bind12=bindEvents;bindEvents=function(){
 bind12();$('#settings-dialog').append(el('p',{id:'backup-status',class:'form-hint',hidden:true,role:'status'}));const settingsClick=$('#settings-btn').onclick;$('#settings-btn').onclick=()=>{settingsClick();refreshBackupStatus();};$('.toolbar-actions').insertBefore(el('button',{id:'badges-btn',class:'small-button','aria-pressed':String(badgesVisible),onclick:()=>{badgesVisible=!badgesVisible;$('#badges-btn').setAttribute('aria-pressed',String(badgesVisible));try{localStorage.setItem('freia-badges',String(badgesVisible));}catch{}renderMap();}},'Badges'),$('#labels-btn'));
 document.addEventListener('keydown',selectAllVisible,true);
 $('#search-all').addEventListener('change',()=>renderMap());
 preparePhotoViewer();
 $$('dialog').forEach(prepareDialogLayout);
 $('#photo-dialog').addEventListener('close',()=>{photoViewer=null;});$('#photo-dialog').addEventListener('keydown',e=>{if(e.target.closest('input,textarea'))return;if(e.key==='ArrowLeft'){e.preventDefault();moveGallery(-1);}if(e.key==='ArrowRight'){e.preventDefault();moveGallery(1);}});
};
init();
