'use strict';
const loadedBuild='0.14.0';
let batchDraft=null,batchBusy=false,versionCheckBusy=false;
const operationalStatuses=['','working','warning','out-of-order'];

function statusMarker(o,u){
 if(!['warning','out-of-order'].includes(o.status))return null;
 const p=decorationLayout(o,u).badge,g=svgEl('g',{class:'operational-marker '+o.status,transform:`translate(${p[0]} ${p[1]}) scale(${u})`,'pointer-events':'none',role:'img','aria-label':statusName(o.status)}),t=svgEl('title');
 t.textContent=statusName(o.status);g.append(t,svgEl('path',{d:'M9 1L18 17H0Z',class:'warning-triangle'}),svgEl('path',{d:'M9 6V11M9 14V14.5',class:'warning-exclamation'}));return g;
}
const map11=renderMap;renderMap=function(...args){
 const previousScale=state.lastScale;map11(...args);if(!state.config||(args[0]===false&&previousScale===state.lastScale)||typeof compactObjectBadge==='function')return;
 const u=screenUnit(),objects=new Map(state.objects.map(o=>[o.id,o]));
 for(const [id,node] of state.mapNodes){node.group.querySelector('.operational-marker')?.remove();const badge=statusMarker(objects.get(id)||{},u);if(badge)node.group.append(badge);}
 if(state.draft){const badge=statusMarker(state.draft,u);if(badge)$('#draft-layer').append(badge);}
};
const details11=renderDetails;renderDetails=function(){
 details11();const o=selectedObject();
 if(o&&!state.draft&&!selection.size){$('.detail-body')?.prepend(el('p',{class:'operational-status '+(o.status||'unset')},'Status: '+statusName(o.status)));}
};
const duplicate11=makeDuplicate;makeDuplicate=function(o){return {...duplicate11(o),status:''};};
const editor11=renderEditor;renderEditor=function(){editor11();const input=$('select[name=status]',$('#editor-form'));if(input)input.onchange=()=>{state.draft.status=input.value;renderMap();updateDirty();};};
const printMap11=printMap;printMap=function(f,objects,area,numbers){const svg=printMap11(f,objects,area,numbers),u=printBounds(f,objects,area)[2]/900,oldFloor=state.floor;state.floor=f.id;try{for(const o of objects){const badge=statusMarker(o,u);if(badge)svg.append(badge);}}finally{state.floor=oldFloor;}return svg;};

function batchFieldValue(record,key){
 return key==='permission_required'?Boolean(record[key]):record[key];
}
function batchValue(records,key){
 const value=batchFieldValue(records[0],key);
 const mixed=records.some(record=>!same(batchFieldValue(record,key),value));
 return {mixed,value:mixed?null:value};
}
function mixedReplacements(records,changes){
 return Object.keys(changes).filter(key=>(!['tags','description'].includes(key)||changes[key].mode==='replace')&&batchValue(records,key).mixed);
}
function batchFieldLabel(key){
 return {category:'Layer',status:'Status',permission_required:'Access restriction',icon:'Icon',tags:'Keywords',description:'Description'}[key];
}
function batchDisplayValue(key,value){
 if(key==='category')return layerPath(value);
 if(key==='status')return statusName(value);
 if(key==='permission_required')return value?'Restricted':'Unrestricted';
 if(key==='icon')return value?iconName(value):'Layer default';
 return (Array.isArray(value)?value.join(', '):value)||'(empty)';
}
function batchSegments(name,label,choices,selected,onChange){
 return el('fieldset',{class:'batch-segments'},el('legend',{class:'sr-only'},label),
  choices.map(([value,text])=>{
   const radio=el('input',{type:'radio',name,value,onchange:()=>onChange(value)});
   radio.checked=value===selected;
   return el('label',{class:'batch-segment'},radio,el('span',{},text));
  }));
}
function batchComparison(records,key,nextValue){
 const rows=[];
 for(const [index,record] of records.entries()){
  const before=batchFieldValue(record,key),after=nextValue(record,index);
  if(!same(before,after))rows.push({title:record.title,before,after});
 }
 return rows;
}
function renderBatchReview(key,rows,applied=false){
 const root=$('#batch-review'),open=root.querySelector('details')?.open||false;
 root.replaceChildren();
 if(!rows.length)return;
 const prefix=applied?'Applied changes':'Preview changes';
 const list=el('div',{class:'batch-comparisons'});
 const details=el('details',{class:'batch-review'},el('summary',{},prefix+' ('+rows.length+')'),list);
 details.open=open;
 let shown=0;
 function showMore(){
  const next=Math.min(shown+30,rows.length);
  for(const row of rows.slice(shown,next)){
   list.append(el('section',{class:'batch-comparison'},el('h3',{},row.title),
    el('div',{class:'batch-comparison-values'},
     el('div',{class:'batch-before'},el('strong',{},'Before'),el('p',{},batchDisplayValue(key,row.before))),
     el('span',{class:'batch-arrow','aria-hidden':'true'},'→'),
     el('div',{class:'batch-after'},el('strong',{},'After'),el('p',{},batchDisplayValue(key,row.after))))));
  }
  shown=next;
  more.hidden=shown>=rows.length;
 }
 const more=el('button',{type:'button',class:'secondary',onclick:showMore},'Show more changes');
 showMore();
 details.append(more);
 root.append(details);
}
function batchProposal(){
 const {key,input,mode,records,mixed,edited}=batchDraft;
 const raw=input.value;
 if(raw==='__mixed__'&&!mode)return {rows:[]};
 if(mode==='replace'&&mixed&&!edited)return {rows:[]};
 let change=raw,error='';
 if(key==='permission_required')change=raw==='true';
 if(key==='icon')change=raw||null;
 if(key==='description')change={mode,value:raw.trim()};
 if(key==='tags'){
  const values=[...new Set(raw.split(',').map(value=>value.trim()).filter(Boolean))];
  if(values.length>30||values.some(value=>[...value].length>100))error='Enter up to 30 keywords, with up to 100 characters each.';
  change={mode,values};
 }
 if(mode&&mode!=='replace'&&!(key==='tags'?change.values.length:change.value))return {rows:[]};
 const rows=batchComparison(records,key,record=>{
  if(key==='description')return mode==='replace'?change.value:[record.description,change.value].filter(Boolean).join('\n\n');
  if(key==='tags'){
   if(mode==='add')return [...new Set([...record.tags,...change.values])];
   if(mode==='remove')return record.tags.filter(tag=>!change.values.includes(tag));
   return change.values;
  }
  return change;
 });
 if(!error&&key==='tags'&&rows.some(row=>row.after.length>30))error='Each object can have up to 30 keywords.';
 if(key==='description'&&rows.some(row=>[...row.after].length>10000))error='Each description can have up to 10,000 characters.';
 return {changes:{[key]:change},rows,error};
}
function refreshBatchPreview(){
 const {rows,error}=batchProposal();
 $('#batch-error').textContent=error||'';
 $('#batch-status').textContent='';
 $('#batch-apply').disabled=Boolean(error)||!rows.length;
 renderBatchReview(batchDraft.key,rows);
}
function selectBatchField(key,mode='replace'){
 const draft=batchDraft,editor=$('#batch-editor');
 draft.key=key;
 draft.mode=['tags','description'].includes(key)?mode:null;
 const current=batchValue(draft.records,key);
 draft.mixed=current.mixed;
 draft.edited=false;
 const textField=draft.mode!==null;
 const input=key==='description'?el('textarea',{rows:4,maxlength:10000}):key==='tags'?el('input',{type:'text',maxlength:3000}):el('select');
 draft.input=input;
 input.setAttribute('aria-label',batchFieldLabel(key));
 const options={
  category:()=>state.config.categories.map(c=>[c.id,layerPath(c.id)]),
  status:()=>operationalStatuses.map(status=>[status,statusName(status)]),
  permission_required:()=>[['false','Unrestricted'],['true','Restricted']],
  icon:()=>[['','Layer default'],...ICON_CATALOG.map(icon=>[icon.id,icon.name])]
 };
 if(!textField){
  if(current.mixed)input.append(el('option',{value:'__mixed__',disabled:true},'Choose a replacement'));
  input.append(...options[key]().map(([value,text])=>el('option',{value},text)));
  input.value=current.mixed?'__mixed__':String(current.value??'');
 }
 const replacement=textField&&!current.mixed
  ? (key==='tags'?(current.value||[]).join(', '):current.value||'') : '';
 if(textField&&mode==='replace')input.value=replacement;
 input.oninput=input.onchange=()=>{draft.edited=true;refreshBatchPreview();};
 const operations=[['replace','Replace'],[key==='tags'?'add':'append','Append']];
 if(key==='tags')operations.push(['remove','Remove']);
 const controls=[
  textField?batchSegments('batch-operation','Operation',operations,mode,nextMode=>{
   if(nextMode===draft.mode)return;
   if(draft.mode==='replace'||nextMode==='replace')input.value=nextMode==='replace'?replacement:'';
   draft.mode=nextMode;
   draft.edited=false;
   refreshBatchPreview();
  }):null,
  labelField(batchFieldLabel(key),input,key==='tags'?'Separate keywords with commas.':null),
  current.mixed?el('p',{class:'form-hint'},'The selected objects have different values for this field.'):null
 ];
 editor.replaceChildren(...controls.filter(Boolean));
 refreshBatchPreview();
}
async function openBatchEditor(){
 if(batchDraft||batchBusy)return;
 if(!state.session?.username)return requireLogin(openBatchEditor);
 if(!await settleDraft())return;
 const records=selectedRecords().map(clone);
 if(!records.length)return;
 batchDraft={records,viewer:accountViewer()};
 const keys=['category','status','permission_required',...(records.every(o=>o.geometry.type==='point')?['icon']:[]),'tags','description'];
 const fieldChoice=batchSegments('batch-field','Field to edit',keys.map(key=>[key,batchFieldLabel(key)]),'category',selectBatchField);
 $('#batch-fields').replaceChildren(fieldChoice,el('div',{id:'batch-editor',class:'batch-editor'}));
 $('#batch-title').textContent='Edit '+records.length+' selected objects';
 selectBatchField('category');
 $('#batch-dialog').showModal();
}
async function applyBatch(){
 if(batchBusy||!batchDraft||batchDraft.stale)return;
 const draft=batchDraft,{key,mode}=draft,{changes,rows,error}=batchProposal();
 if(error||!rows.length)return;
 const mixed=mixedReplacements(draft.records,changes);
 batchBusy=true;
 let saving=false;
 try{
  if(mixed.length&&!await confirmNear($('#batch-apply'),
   'Replace the different '+batchFieldLabel(key).toLowerCase()+' values across the '+draft.records.length+' selected objects?',
   {title:'Replace different values?',accept:'Apply',cancel:'Keep editing'}))return;
  if(batchDraft!==draft||draft.viewer!==accountViewer())return;
  saving=state.busy=true;
  $('#batch-error').textContent='';
  for(const control of $$('input,select,textarea,button',$('#batch-dialog')))control.disabled=true;
  const result=await api('/object-batch-edit',{method:'POST',body:{
   objects:draft.records.map(o=>({id:o.id,version:o.version})),changes,overwrite_mixed:mixed
  }});
  result.objects.forEach(replaceObject);
  if(batchDraft!==draft)return;
  const applied=batchComparison(draft.records,key,(_,index)=>batchFieldValue(result.objects[index],key));
  const reviewWasOpen=$('#batch-review').querySelector('details')?.open;
  draft.records=result.objects;
  renderAll();
  selectBatchField(key,mode||'replace');
  renderBatchReview(key,applied,true);
  if(reviewWasOpen&&applied.length)$('#batch-review').querySelector('details').open=true;
  $('#batch-status').textContent=result.changed+' object'+(result.changed===1?'':'s')+' updated.';
  draft.input.focus();
 }catch(e){
  draft.stale=e.status===409;
  $('#batch-error').textContent=e.message+(draft.stale?' Close and reopen batch editing to load current values.':'');
 }finally{
  batchBusy=false;
  if(saving)state.busy=false;
  if(saving&&batchDraft===draft){
   for(const control of $$('input,select,textarea,button',$('#batch-dialog')))control.disabled=false;
   const next=batchProposal();
   $('#batch-apply').disabled=draft.stale||Boolean(next.error)||!next.rows.length;
  }
 }
}
function clearBatch(){
 batchDraft=null;
 $('#batch-dialog').close();
 $('#batch-fields').replaceChildren();
 $('#batch-review').replaceChildren();
}
function closeBatch(){if(!batchBusy)clearBatch();}

Object.assign(state,{measureType:'line',measureFinished:false});
function measurementStats(points,type,m){
 const segments=points.slice(1).map((p,i)=>dist(points[i],p)*m);
 if(type==='polygon'&&points.length>=3)segments.push(dist(points.at(-1),points[0])*m);
 const total=segments.reduce((a,b)=>a+b,0),area=type==='polygon'&&points.length>=3?Math.abs(points.reduce((a,p,i)=>{const q=points[(i+1)%points.length];return a+p[0]*q[1]-q[0]*p[1];},0))/2*m*m:null;
 return {segments,total,area};
}
function simplePolygon(points){
 const orient=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
 const on=(a,b,p)=>Math.abs(orient(a,b,p))<1e-7&&p[0]>=Math.min(a[0],b[0])-1e-7&&p[0]<=Math.max(a[0],b[0])+1e-7&&p[1]>=Math.min(a[1],b[1])-1e-7&&p[1]<=Math.max(a[1],b[1])+1e-7;
 const hit=(a,b,c,d)=>orient(a,b,c)*orient(a,b,d)<0&&orient(c,d,a)*orient(c,d,b)<0||on(a,b,c)||on(a,b,d)||on(c,d,a)||on(c,d,b);
 for(let i=0;i<points.length;i++)for(let j=i+1;j<points.length;j++){if(j===i+1||(i===0&&j===points.length-1))continue;if(hit(points[i],points[(i+1)%points.length],points[j],points[(j+1)%points.length]))return false;}
 return measurementStats(points,'polygon',1).area>1e-8;
}
function setMeasurementType(type){state.measureType=type;state.measurePoints=[];state.measureFinished=false;for(const name of ['line','polyline','polygon'])$('#measure-'+name)?.setAttribute('aria-pressed',String(name===type));renderOverlay();}
function hideAllLayers(){state.categories.clear();selection.clear();if(!state.draft)state.selected=null;selectionChanged();renderCategories();}
function canFinishMeasurement(){
 const points=state.measurePoints;
 return points.length>=(state.measureType==='polygon'?3:2)&&(state.measureType!=='polygon'||simplePolygon(points));
}
function measurementHelp(){
 if(state.measureFinished||!state.measurePoints.length)return 'Esc: close Measure';
 return canFinishMeasurement()?'Enter or Esc: finish':'Click to add points · Esc: discard';
}
function measurementKey(e){
 if(!state.measure||!['Escape','Enter'].includes(e.key)||e.target.closest('input,textarea,select,dialog'))return;
 e.preventDefault();e.stopImmediatePropagation();
 if(e.key==='Enter'){finishMeasurement();return;}
 if(state.measurePoints.length&&!state.measureFinished){
  if(canFinishMeasurement())finishMeasurement();else{state.measurePoints=[];state.measureFinished=false;renderOverlay();}
 }else{state.measure=false;state.measurePoints=[];state.measureFinished=false;$('#measure-btn').setAttribute('aria-pressed','false');renderOverlay();}
}
function finishMeasurement(){
 if(!state.measure)return;const n=state.measureType==='polygon'?3:2;if(state.measurePoints.length<n){toast('Choose at least '+n+' points.');return;}
 if(state.measureType==='polygon'&&!simplePolygon(state.measurePoints)){toast('The polygon must enclose an area and its edges must not cross. Undo the last point to adjust it.');return;}
 state.measureFinished=true;renderOverlay();
}
function renderMeasurements(layer,u){
 const tools=$('#measurement-tools');if(tools)tools.hidden=!state.measure;
 if(!state.measure||!metric())return;
 const points=state.measurePoints.slice(),preview=!state.measureFinished&&points.length&&state.pointer&&state.pointer.every(Number.isFinite)&&dist(points.at(-1),state.pointer)>.01;
 const shown=preview?[...points,state.pointer]:points,polygon=state.measureType==='polygon'&&shown.length>=3,stats=measurementStats(shown,polygon?'polygon':'line',metric());
 if(shown.length>1){layer.append(svgEl(polygon?'polygon':'polyline',{points:shown.map(p=>p.join(',')).join(' '),class:'measurement-shape',fill:polygon?'#e4514c14':'none',stroke:'#e4514c','stroke-width':2,'vector-effect':'non-scaling-stroke','stroke-dasharray':state.measureFinished?'none':'5 4'}));
  stats.segments.forEach((length,i)=>{const a=shown[i],b=shown[(i+1)%shown.length];overlayText(layer,length.toFixed(2)+' m',(a[0]+b[0])/2,(a[1]+b[1])/2-8*u,u);});
 }
 points.forEach((p,i)=>{layer.append(svgEl('circle',{cx:p[0],cy:p[1],r:4*u,fill:'#e4514c',stroke:'white','stroke-width':u}));overlayText(layer,String(i+1),p[0]+7*u,p[1]+12*u,u,'start');});
 if($('#measure-summary')){$('#measure-summary').textContent=(preview?'Preview · ':'')+(state.measureType==='polygon'?'Perimeter: ':'Total: ')+stats.total.toFixed(2)+' m'+(stats.area!==null?' · Area: '+stats.area.toFixed(2)+' m²':'')+(state.measureFinished?' · Finished':'');$('#measure-finish').disabled=state.measureFinished||points.length<(state.measureType==='polygon'?3:2);$('#measure-undo').disabled=!points.length;}
}
const up11=mapUp;mapUp=function(e){
 if(state.measure&&state.drag&&!state.drag.moved){const p=mapPoint(e);state.drag=null;if($('#map').hasPointerCapture(e.pointerId))$('#map').releasePointerCapture(e.pointerId);if(state.measureFinished){if(state.measureType!=='line')return;state.measurePoints=[];state.measureFinished=false;}if(!p.every(Number.isFinite))return;if(state.measurePoints.length>=500){toast('Use up to 500 measurement points.');return;}if(!state.measurePoints.length||dist(state.measurePoints.at(-1),p)>.01)state.measurePoints.push(p);if(state.measureType==='line'&&state.measurePoints.length===2)state.measureFinished=true;renderOverlay();return;}up11(e);
};
const floor11=setFloorDirect;setFloorDirect=function(...args){state.measureFinished=false;return floor11(...args);};

function refreshBlocker(){
 if(state.busy||batchBusy||accountFormBusy||privatePublishing)return 'Wait for the current save or upload to finish.';
 if(state.draft||state.drawing.length||state.routeAppend)return 'Save or cancel your object changes before refreshing.';
 if(state.setup||state.layerDraft||batchDraft)return 'Finish or cancel the open editing panel before refreshing.';
 if($('#user-form')&&!$('#user-form').hidden&&$('#users-dialog').open)return 'Save or cancel your account changes before refreshing.';
 if($('#password-dialog')?.open)return 'Finish or cancel the password change before refreshing.';
 if(state.importPreview&&$('#import-dialog')?.open)return 'Finish or close the import preview before refreshing.';
 return null;
}
async function checkVersion(){
 if(document.hidden||versionCheckBusy)return;versionCheckBusy=true;
 try{const response=await fetch('/api/version',{cache:'no-store',credentials:'same-origin'});if(!response.ok)return;const result=await response.json();const banner=$('#update-banner');banner.hidden=result.build===loadedBuild;document.body.classList.toggle('update-available',!banner.hidden);$('#update-message').textContent='A new version of FREIA is available (v'+result.version+'). Refresh when you are ready.';}
 catch{/* Normal data polling reports connectivity separately. */}finally{versionCheckBusy=false;}
}
function refreshApplication(){const reason=refreshBlocker();if(reason){$('#update-feedback').textContent=reason;return;}location.reload();}

const editUser11=editUser;editUser=function(user=null){editUser11(user);if(accountFormBusy)return;let button=$('#remove-user-btn');button?.remove();if(user&&user.username!==state.session?.username){button=el('button',{id:'remove-user-btn',type:'button',class:'danger',onclick:removeUser},'Permanently remove user');$('#user-form').append(button);}};
async function removeUser(){
 if(accountFormBusy||!managedUser)return;const user=managedUser,button=$('#remove-user-btn');accountFormBusy=true;button.disabled=true;
 try{const review=await api('/admin/users/delete-preview',{method:'POST',body:{username:user.username,version:user.version}});
  if(!await confirmNear(button,'Permanently remove '+user.username+'?\n\nThis will permanently delete '+review.private_count+' private object'+(review.private_count===1?'':'s')+', including those in Trash, their history and attachments used only by this account. Shared objects and historical author attribution will remain. This cannot be undone.',{title:'Permanently remove account?',accept:'Permanently remove',cancel:'Cancel'}))return;
  await api('/admin/users',{method:'DELETE',body:{username:user.username,version:user.version,confirm_private_count:review.private_count}});$('#user-form').reset();$('#user-form').hidden=true;managedUser=null;await loadUsers();toast('Account permanently removed.');
 }catch(e){$('#user-form-error').textContent=e.message;}finally{accountFormBusy=false;button.disabled=false;}
}
const identity11=renderIdentity;renderIdentity=function(){const before=lastPrivateViewer;identity11();if(before!==lastPrivateViewer&&batchDraft)clearBatch();};
const toolbar11=updateSelectionBar;updateSelectionBar=function(){toolbar11();const button=$('#selection-edit');if(button)button.hidden=!state.session?.username;};
const bind11=bindEvents;bindEvents=function(){
 bind11();$('#all-layers').parentNode.insertBefore(el('button',{id:'hide-layers',class:'text-button',onclick:hideAllLayers},'Hide all'),$('#all-layers').nextSibling);$('#selection-bar').insertBefore(el('button',{id:'selection-edit',class:'secondary',onclick:openBatchEditor},'Edit selected'),$('#selection-delete'));
 $('#batch-close').onclick=closeBatch;$('#batch-cancel').onclick=closeBatch;$('#batch-apply').onclick=applyBatch;
 $('#batch-dialog').addEventListener('cancel',e=>{e.preventDefault();closeBatch();});
 $('#app-refresh').onclick=refreshApplication;checkVersion();setInterval(checkVersion,30000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)checkVersion();});window.addEventListener('focus',checkVersion);
 const tools=el('div',{id:'measurement-tools',hidden:true},el('div',{class:'measurement-types',role:'group','aria-label':'Measurement tool'},...['line','polyline','polygon'].map(type=>el('button',{id:'measure-'+type,type:'button',class:'secondary','aria-pressed':String(type===state.measureType),onclick:()=>setMeasurementType(type)},type[0].toUpperCase()+type.slice(1)))),el('span',{id:'measure-summary','aria-live':'polite'}),el('button',{id:'measure-undo',class:'secondary',onclick:()=>{state.measurePoints.pop();state.measureFinished=false;renderOverlay();}},'Undo last point'),el('button',{id:'measure-finish',class:'secondary',onclick:finishMeasurement},'Finish'),el('button',{class:'secondary',onclick:()=>{state.measurePoints=[];state.measureFinished=false;renderOverlay();}},'Clear'),el('button',{class:'secondary',onclick:()=>{state.measure=false;state.measurePoints=[];state.measureFinished=false;$('#measure-btn').setAttribute('aria-pressed','false');renderOverlay();}},'Close'));
 $('#map-viewport').append(tools);const oldMeasure=$('#measure-btn'),newMeasure=el('button',{id:'measure-btn',class:'small-button',type:'button','aria-pressed':'false',disabled:!metric()},'Measure');oldMeasure.parentNode.insertBefore(newMeasure,oldMeasure);oldMeasure.remove();newMeasure.onclick=async()=>{if(state.setup)return;if(!state.measure&&!await settleDraft())return;state.measure=!state.measure;setMeasurementType('line');state.measureFinished=false;state.measurePoints=[];$('#measure-btn').setAttribute('aria-pressed',String(state.measure));renderAll();};
 document.addEventListener('keydown',measurementKey,true);
 window.addEventListener('beforeunload',e=>{if(batchDraft||accountFormBusy){e.preventDefault();e.returnValue='';}});
};

