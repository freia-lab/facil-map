'use strict';
let objectScope='both',privateRows=[],privateSelection=new Set(),privateLoading=false,privatePublishing=false,privateLoadTicket=0,lastPrivateViewer;
const accountViewer=()=>state.config?.auth_mode==='accounts'?state.session?.username||null:null;
const isPrivate=o=>o?.visibility==='private';
// Discard responses begun under a different account, including late dialog loads.
const api09=api;api=async function(path,options={}){const who=accountViewer();const result=await api09(path,options);if(who!==accountViewer()&&!path.startsWith('/session'))throw new Error('Your account changed. Reopen this panel.');return result;};
const inObjectScope=o=>!isPrivate(o)?objectScope!=='private':Boolean(accountViewer()&&o.owner===accountViewer()&&objectScope!=='shared');
const visible09=visibleObjects;visibleObjects=function(){return visible09().filter(inObjectScope);};
const matched09=matchedObjects;matchedObjects=function(){return matched09().filter(inObjectScope);};
function privateBadge(){return el('span',{class:'private-badge'},'Private');}
const results09=renderResults;renderResults=function(){results09();const rows=matchedObjects();$$('.result',$('#results')).forEach((node,i)=>{if(isPrivate(rows[i]))node.querySelector('strong').append(' ',privateBadge());});};
const details09=renderDetails;renderDetails=function(){details09();if(!state.draft&&isPrivate(selectedObject()))$('.detail-header')?.append(privateBadge());};
const map09=renderMap;renderMap=function(...args){
 const previousScale=state.lastScale;map09(...args);if(!state.config||(args[0]===false&&previousScale===state.lastScale))return;const u=screenUnit(),objects=new Map(state.objects.map(o=>[o.id,o]));
 for(const [id,node] of state.mapNodes){const o=objects.get(id);let badge=node.group.querySelector('.private-marker');if(!isPrivate(o)){badge?.remove();continue;}if(!badge){badge=svgEl('g',{class:'private-marker','pointer-events':'none'});const title=svgEl('title');title.textContent='Private — only you can see this object';badge.append(title,svgEl('rect',{x:0,y:4,width:9,height:7,rx:1}),svgEl('path',{d:'M2 4V2.7a2.5 2.5 0 015 0V4',fill:'none'}));node.group.append(badge);}const p=routeLabelPoint(o),point=o.geometry.type==='point';badge.setAttribute('transform',`translate(${p[0]+(point?11:2)*u} ${p[1]+(point?7:0)*u}) scale(${u})`);}
};
const duplicate09=makeDuplicate;makeDuplicate=function(o){const copy=duplicate09(o);copy.visibility=accountViewer()?'private':'shared';return copy;};
const editor09=renderEditor;renderEditor=function(){
 const d=state.draft;if(!d.id&&d.visibility===undefined)d.visibility=accountViewer()?'private':'shared';editor09();const form=$('#editor-form'),actions=form.querySelector('.editor-actions'),save=$('#save-btn');
 save.textContent=isPrivate(d)?'Save privately':'Save object';
 const notice=el('p',{class:'visibility-notice'},isPrivate(d)?'Private · Visible only to you. Publish later from My private objects.':'Shared · Saved changes are visible to everyone.');form.insertBefore(notice,form.firstChild);
 if(!d.id&&accountViewer()){
  save.textContent='Save privately';actions.insertBefore(el('button',{id:'publish-new-btn',type:'button',class:'secondary',onclick:saveNewShared},'Save and publish'),actions.children[1]);
 }
};
async function saveNewShared(event){
 if(state.busy||!state.draft||state.draft.id)return;const button=event.currentTarget,form=$('#editor-form');if(form.reportValidity&&!form.reportValidity())return;
 if(!await confirmNear(button,'Save this new object so everyone can see it? Published objects cannot be made private.',{title:'Publish new object?',accept:'Save and publish',cancel:'Keep editing'}))return;
 const draft=state.draft,previous=draft.visibility;draft.visibility='shared';const ok=await saveDraft();if(!ok&&state.draft===draft)draft.visibility=previous;
}
const save09=saveDraft;saveDraft=async function(event){const privateSave=isPrivate(state.draft),ok=await save09(event);if(ok){const saved=selectedObject();if(saved&&!inObjectScope(saved)){objectScope='both';$('#object-scope').value='both';renderResults();renderMap();}if(privateSave)toast('Object saved privately. Only you can see it.');}return ok;};
function updatePrivateSelection(){const button=$('#publish-selected');button.textContent='Publish selected'+(privateSelection.size?' ('+privateSelection.size+')':'');button.disabled=privateLoading||privatePublishing||!privateSelection.size;}
function renderPrivateRows(){
 const list=$('#private-list');list.replaceChildren();
 if(!privateRows.length){list.append(el('p',{class:'private-empty'},'You have no private objects. Create an object or duplicate one, then choose Save privately.'));updatePrivateSelection();return;}
 for(const o of privateRows){const box=el('input',{type:'checkbox','aria-label':'Publish '+o.title,onchange:()=>{if(box.checked)privateSelection.add(o.id);else privateSelection.delete(o.id);updatePrivateSelection();}});box.checked=privateSelection.has(o.id);
  list.append(el('div',{class:'private-row'},box,el('button',{type:'button',class:'private-object-link',onclick:async()=>{if(privatePublishing)return;$('#private-dialog').close();replaceObject(o);objectScope='both';$('#object-scope').value='both';await selectObject(o,true);}},el('strong',{},o.title),el('small',{},objectFloorIds(o).map(floorName).join(' / ')+' · '+category(o.category).name+' · Updated '+date(o.updated_at)))));
 }updatePrivateSelection();
}
async function loadPrivateObjects(){
 const ticket=++privateLoadTicket,viewer=accountViewer();privateLoading=true;privateSelection.clear();privateRows=[];renderPrivateRows();$('#private-error').textContent='';$('#private-list').replaceChildren(el('p',{},'Loading private objects…'));
 try{const result=await api('/private-objects');if(ticket!==privateLoadTicket||accountViewer()!==viewer)return;privateRows=result.objects;renderPrivateRows();}
 catch(e){if(ticket===privateLoadTicket){$('#private-error').textContent=e.message;$('#private-list').replaceChildren();}}
 finally{if(ticket===privateLoadTicket){privateLoading=false;updatePrivateSelection();}}
}
async function openPrivateObjects(){if(!accountViewer()||!await settleDraft($('#private-objects-btn')))return;renderAll();$('#private-dialog').showModal();await loadPrivateObjects();}
async function publishSelected(){
 if(privateLoading||privatePublishing||!privateSelection.size)return;
 const selected=privateRows.filter(o=>privateSelection.has(o.id));
 if(!await confirmNear($('#publish-selected'),'Publish '+selected.length+' selected object'+(selected.length===1?'':'s')+'? They and their attached files will be visible to everyone. This cannot be undone.',{title:'Publish selected objects?',accept:'Publish selected',cancel:'Keep private'}))return;
 privatePublishing=true;state.busy=true;updatePrivateSelection();$$('input,button',$('#private-dialog')).forEach(b=>b.disabled=true);$('#private-error').textContent='';
 try{const result=await api('/publish',{method:'POST',body:{objects:selected.map(o=>({id:o.id,version:o.version}))}});for(const o of result.objects)replaceObject(o);state.syncToken=null;renderAll();await loadPrivateObjects();toast(result.objects.length+' object'+(result.objects.length===1?'':'s')+' published.');}
 catch(e){await loadPrivateObjects();$('#private-error').textContent=e.status===409?'The list changed. Review it and select objects again. Nothing was published by this request.':e.message+' The list has been reloaded; check which objects remain private before trying again.';}
 finally{privatePublishing=false;state.busy=false;$$('input,button',$('#private-dialog')).forEach(b=>b.disabled=false);updatePrivateSelection();}
}
const identity09=renderIdentity;renderIdentity=function(){
 identity09();const current=accountViewer();$('#private-objects-btn').hidden=!current;$('#object-scope-label').hidden=!current;
 if(lastPrivateViewer!==undefined&&lastPrivateViewer!==current){
  state.dataToken++;state.historyToken++;state.syncToken=null;state.objects=state.objects.filter(o=>!isPrivate(o)||(current&&o.owner===current));state.selected=null;clearDraft();state.edit=false;state.explicitEdit=false;state.conflict=null;state.importPreview=null;
  privateLoadTicket++;privateRows=[];privateSelection.clear();privateLoading=false;$('#private-list').replaceChildren();$('#import-results').replaceChildren();$('#activity-list').replaceChildren();$('#conflict-fields').replaceChildren();
  for(const id of ['private-dialog','photo-dialog','activity-dialog','conflict-dialog','import-dialog','export-dialog'])$('#'+id).close();$('#photo-full').src='';$('#photo-caption').textContent='';
  objectScope='both';$('#object-scope').value='both';state.matchCache.clear();state.mapNodes.clear();state.orderKey='';$('#objects-layer').replaceChildren();renderAll();
  setTimeout(()=>{if(accountViewer()===current)refresh(true);},0);
 }lastPrivateViewer=current;
};
const bind09=bindEvents;bindEvents=function(){
 bind09();$('#private-objects-btn').onclick=openPrivateObjects;$('#private-close').onclick=()=>{if(!privatePublishing)$('#private-dialog').close();};$('#private-dialog').addEventListener('cancel',e=>{if(privatePublishing)e.preventDefault();});
 $('#private-reload').onclick=loadPrivateObjects;$('#private-all').onclick=()=>{if(privateLoading||privatePublishing)return;privateSelection=new Set(privateRows.map(o=>o.id));renderPrivateRows();};$('#private-none').onclick=()=>{privateSelection.clear();renderPrivateRows();};$('#publish-selected').onclick=publishSelected;
 $('#object-scope').onchange=async e=>{const select=e.currentTarget,next=select.value;select.value=objectScope;if(!await settleDraft(select))return;objectScope=next;select.value=next;if(selectedObject()&&!inObjectScope(selectedObject()))state.selected=null;renderAll();};
};

// Hold controls never run their action from a click (including synthesized clicks).
let activeHold=null;
function cancelActiveHold(){if(activeHold)activeHold();}
function holdButton(button,action,duration=1000){
 let timer=null,held=false,fired=false;
 const reset=()=>{clearTimeout(timer);timer=null;held=false;fired=false;button.classList.remove('holding');if(activeHold===reset)activeHold=null;};
 const start=()=>{
  if(held||button.disabled||state.busy)return;cancelActiveHold();held=true;fired=false;activeHold=reset;button.classList.add('holding');
  timer=setTimeout(()=>{timer=null;if(!held||fired||!button.isConnected||button.disabled||state.busy){reset();return;}fired=true;action();},duration);
 };
 button.classList.add('hold-button');button.style.setProperty('--hold-duration',duration+'ms');button.setAttribute('aria-label','Hold Delete for 1 second');button.title='Hold for 1 second, then confirm deletion';
 button.onclick=e=>{e.preventDefault();};
 button.onpointerdown=e=>{if(e.button!==0||e.isPrimary===false)return;e.preventDefault();button.focus();start();};
 button.onpointerup=button.onpointerleave=button.onpointercancel=button.onblur=reset;
 button.onkeydown=e=>{if(![' ','Enter'].includes(e.key))return;e.preventDefault();if(!e.repeat)start();};
 button.onkeyup=e=>{if([' ','Enter'].includes(e.key)){e.preventDefault();reset();}};
 button.oncontextmenu=e=>e.preventDefault();return button;
}
const editor091=renderEditor;renderEditor=function(){
 cancelActiveHold();editor091();const form=$('#editor-form'),actions=form.querySelector('.editor-actions'),remove=form.querySelector('.danger');
 if(remove){remove.remove();actions.classList.add('delete-actions');actions.append(holdButton(el('button',{id:'delete-btn',type:'button',class:'danger'},'Hold Delete'),()=>deleteDraft()));}
};
const bind091=bindEvents;bindEvents=function(){bind091();window.addEventListener('blur',cancelActiveHold);document.addEventListener('visibilitychange',()=>{if(document.hidden)cancelActiveHold();});document.addEventListener('pointerup',cancelActiveHold);};
