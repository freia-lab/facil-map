'use strict';
const loadedBuild='0.13.3';
let batchDraft=null,batchBusy=false,batchReview=null,versionCheckBusy=false;
const operationalStatuses=['','working','warning','out-of-order'];

function statusMarker(o,u){
 if(!['warning','out-of-order'].includes(o.status))return null;
 const p=decorationLayout(o,u).badge,g=svgEl('g',{class:'operational-marker '+o.status,transform:`translate(${p[0]} ${p[1]}) scale(${u})`,'pointer-events':'none',role:'img','aria-label':statusName(o.status)}),t=svgEl('title');
 t.textContent=statusName(o.status);g.append(t,svgEl('path',{d:'M9 1L18 17H0Z',class:'warning-triangle'}),svgEl('path',{d:'M9 6V11M9 14V14.5',class:'warning-exclamation'}));return g;
}
const map11=renderMap;renderMap=function(...args){
 const previousScale=state.lastScale;map11(...args);if(!state.config||(args[0]===false&&previousScale===state.lastScale))return;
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

function batchValue(records,key){const get=o=>key==='permission_required'?Boolean(o?.[key]):o?.[key],first=get(records[0]),mixed=records.some(o=>!same(get(o),first));return {mixed,value:mixed?null:first};}
function batchChanges(){
 const changes={};for(const [key,row] of Object.entries(batchDraft?.fields||{}))if(row.enabled.checked){
  if(key==='tags')changes[key]={mode:row.mode.value,values:row.input.value.split(',').map(v=>v.trim()).filter(Boolean)};
  else if(key==='description')changes[key]={mode:row.mode.value,value:row.input.value};
  else if(key==='permission_required')changes[key]=row.input.value==='__mixed__'?'__mixed__':row.input.value==='true';
  else changes[key]=key==='icon'?(row.input.value||null):row.input.value;
 }return changes;
}
function mixedReplacements(records,changes){return Object.keys(changes).filter(k=>(!['tags','description'].includes(k)||changes[k].mode==='replace')&&batchValue(records,k).mixed);}
function batchFieldLabel(key){return {category:'Layer',status:'Status',permission_required:'Unauthorized access not permitted',icon:'Icon',tags:'Keywords',description:'Description'}[key];}
function batchSummary(key,c){
 if(key==='permission_required')return c?'Required':'Not required';if(key==='category')return layerPath(c);if(key==='status')return statusName(c);if(key==='icon')return c||'Layer default';
 return c.mode+': '+(key==='tags'?c.values.join(', '):c.value||'(empty)');
}
function invalidateBatchReview(){batchReview=null;$('#batch-review').replaceChildren();$('#batch-apply').disabled=!Object.keys(batchChanges()).length;}
async function openBatchEditor(){
 if(!state.session?.username)return requireLogin(openBatchEditor);
 if(!await settleDraft())return;const records=selectedRecords().map(clone);if(!records.length)return;
 batchDraft={records,fields:{},viewer:accountViewer()};batchReview=null;const form=$('#batch-fields');form.replaceChildren();
 $('#batch-title').textContent='Edit '+records.length+' selected objects';$('#batch-error').textContent='';
 for(const key of ['category','status','permission_required',...(records.every(o=>o.geometry.type==='point')?['icon']:[]),'tags','description']){
  const current=batchValue(records,key),enabled=el('input',{type:'checkbox','aria-label':'Change '+batchFieldLabel(key)}),controls=el('fieldset',{disabled:true}),input=key==='description'?el('textarea',{rows:4,maxlength:10000}):['category','status','icon','permission_required'].includes(key)?el('select'):el('input',{maxlength:3000});
  input.setAttribute('aria-label',batchFieldLabel(key)+' new value');let mode=null;
  if(key==='category')input.append(...state.config.categories.map(c=>el('option',{value:c.id},layerPath(c.id))));
  if(key==='permission_required')input.append(el('option',{value:'false'},'Not required'),el('option',{value:'true'},'Required'));
  if(key==='status')input.append(...operationalStatuses.map(s=>el('option',{value:s},statusName(s))));
  if(key==='icon')input.append(el('option',{value:''},'Layer default'),...ICON_CATALOG.map(i=>el('option',{value:i.id},i.name)));
  if(current.mixed&&['category','status','icon','permission_required'].includes(key))input.prepend(el('option',{value:'__mixed__',disabled:true},'Mixed values — choose a replacement'));
  input.value=key==='permission_required'&&!current.mixed?String(Boolean(current.value)):current.mixed?(['category','status','icon','permission_required'].includes(key)?'__mixed__':''):key==='tags'?(current.value||[]).join(', '):(current.value||'');
  if(current.mixed)input.placeholder='Mixed values';
  if(['tags','description'].includes(key)){
   mode=el('select',{'aria-label':batchFieldLabel(key)+' operation'});
   for(const name of key==='tags'?['replace','add','remove']:['replace','append'])mode.append(el('option',{value:name},name[0].toUpperCase()+name.slice(1)));
   let previous='replace';mode.onchange=()=>{if(previous==='replace'||mode.value==='replace')input.value='';previous=mode.value;invalidateBatchReview();};controls.append(mode);
  }
  controls.append(input);enabled.onchange=()=>{controls.disabled=!enabled.checked;invalidateBatchReview();};input.oninput=input.onchange=invalidateBatchReview;
  form.append(el('section',{class:'batch-field'},el('label',{class:'batch-enable'},enabled,'Change '+batchFieldLabel(key)),el('p',{class:'form-hint'},current.mixed?'Current values: Mixed values':'Current value: '+(key==='category'?layerPath(current.value):key==='status'?statusName(current.value):key==='permission_required'?(current.value?'Required':'Not required'):key==='icon'?(current.value?iconName(current.value):'Layer default'):Array.isArray(current.value)?current.value.join(', ')||'(empty)':current.value||'(empty)')),controls));
  batchDraft.fields[key]={enabled,input,mode,controls};
 }
 invalidateBatchReview();$('#batch-dialog').showModal();
}
async function applyBatch(){
 if(batchBusy||!batchDraft)return;
 const draft=batchDraft,changes=batchChanges(),keys=Object.keys(changes);if(!keys.length)return;
 if(keys.some(k=>changes[k]==='__mixed__')){$('#batch-error').textContent='Choose a replacement for every enabled field.';return;}
 const mixed=mixedReplacements(draft.records,changes);batchBusy=true;
 try{
  if(mixed.length&&!await confirmNear($('#batch-apply'),'These fields have different existing values across the '+draft.records.length+' selected objects. Replace them all?\n\n'+mixed.map(k=>batchFieldLabel(k)+': '+batchSummary(k,changes[k])).join('\n'),{title:'Replace different values?',accept:'Apply changes',cancel:'Keep editing'}))return;
  if(batchDraft!==draft||draft.viewer!==accountViewer())return;
  state.busy=true;$('#batch-error').textContent='';for(const n of $$('input,select,textarea,button',$('#batch-dialog')))n.disabled=true;
  const result=await api('/object-batch-edit',{method:'POST',body:{objects:draft.records.map(o=>({id:o.id,version:o.version})),changes,overwrite_mixed:mixed}});
  result.objects.forEach(replaceObject);batchDraft=null;$('#batch-dialog').close();renderAll();toast(result.changed+' object'+(result.changed===1?'':'s')+' updated.');
 }catch(e){$('#batch-error').textContent=e.message+' Close and reopen batch editing to load current values.';}
 finally{batchBusy=false;state.busy=false;if(batchDraft===draft){for(const n of $$('input,select,textarea,button',$('#batch-dialog')))n.disabled=false;for(const row of Object.values(draft.fields))row.controls.disabled=!row.enabled.checked;invalidateBatchReview();}}
}
function closeBatch(){if(batchBusy)return;batchDraft=null;batchReview=null;$('#batch-dialog').close();$('#batch-fields').replaceChildren();$('#batch-review').replaceChildren();}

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
function measurementKey(e){
 if(!state.measure||!['Escape','Enter'].includes(e.key)||e.target.closest('input,textarea,select,dialog'))return;
 e.preventDefault();e.stopImmediatePropagation();
 if(e.key==='Enter'){finishMeasurement();return;}
 if(state.measurePoints.length&&!state.measureFinished){
  const valid=state.measurePoints.length>=(state.measureType==='polygon'?3:2)&&(state.measureType!=='polygon'||simplePolygon(state.measurePoints));
  if(valid)finishMeasurement();else{state.measurePoints=[];state.measureFinished=false;renderOverlay();}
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
const identity11=renderIdentity;renderIdentity=function(){const before=lastPrivateViewer;identity11();if(before!==lastPrivateViewer&&batchDraft){batchDraft=null;batchReview=null;$('#batch-dialog').close();$('#batch-fields').replaceChildren();$('#batch-review').replaceChildren();}};
const toolbar11=updateSelectionBar;updateSelectionBar=function(){toolbar11();const button=$('#selection-edit');if(button)button.hidden=!state.session?.username;};
const bind11=bindEvents;bindEvents=function(){
 bind11();$('#all-layers').parentNode.insertBefore(el('button',{id:'hide-layers',class:'text-button',onclick:hideAllLayers},'Hide all'),$('#all-layers').nextSibling);$('#selection-bar').insertBefore(el('button',{id:'selection-edit',class:'secondary',onclick:openBatchEditor},'Edit selected'),$('#selection-delete'));
 $('#batch-close').onclick=closeBatch;$('#batch-cancel').onclick=closeBatch;$('#batch-apply').onclick=applyBatch;
 $('#batch-dialog').addEventListener('cancel',e=>{e.preventDefault();closeBatch();});
 $('#app-refresh').onclick=refreshApplication;checkVersion();setInterval(checkVersion,30000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)checkVersion();});window.addEventListener('focus',checkVersion);
 const tools=el('div',{id:'measurement-tools',hidden:true},el('div',{class:'measurement-types',role:'group','aria-label':'Measurement tool'},...['line','polyline','polygon'].map(type=>el('button',{id:'measure-'+type,type:'button',class:'secondary','aria-pressed':String(type===state.measureType),onclick:()=>setMeasurementType(type)},type[0].toUpperCase()+type.slice(1)))),el('span',{id:'measure-summary','aria-live':'polite'}),el('button',{id:'measure-undo',class:'secondary',onclick:()=>{state.measurePoints.pop();state.measureFinished=false;renderOverlay();}},'Undo last point'),el('button',{id:'measure-finish',class:'secondary',onclick:finishMeasurement},'Finish'),el('button',{class:'secondary',onclick:()=>{state.measurePoints=[];state.measureFinished=false;renderOverlay();}},'Clear'),el('button',{class:'secondary',onclick:()=>{state.measure=false;state.measurePoints=[];state.measureFinished=false;$('#measure-btn').setAttribute('aria-pressed','false');renderOverlay();}},'Close'));
 $('#map-viewport').append(tools);const oldMeasure=$('#measure-btn'),newMeasure=el('button',{id:'measure-btn',class:'small-button',type:'button','aria-pressed':'false',disabled:!metric()},'Measure');oldMeasure.parentNode.insertBefore(newMeasure,oldMeasure);oldMeasure.remove();newMeasure.onclick=async()=>{if(state.setup)return;if(!state.measure&&!await settleDraft())return;state.measure=!state.measure;setMeasurementType('line');state.measureFinished=false;state.measurePoints=[];selectMode=false;$('#select-mode').setAttribute('aria-pressed','false');$('#measure-btn').setAttribute('aria-pressed',String(state.measure));renderAll();};
 document.addEventListener('keydown',measurementKey,true);
 window.addEventListener('beforeunload',e=>{if(batchDraft||accountFormBusy){e.preventDefault();e.returnValue='';}});
};

