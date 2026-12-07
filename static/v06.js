'use strict';
let planWeight='default',objectWeight='default';
try{planWeight=localStorage.getItem('freia-plan-weight')||'default';objectWeight=localStorage.getItem('freia-object-weight')||'default';}catch{}
if(!['thin','default','thick'].includes(planWeight))planWeight='default';if(!['thin','default','thick'].includes(objectWeight))objectWeight='default';
const appearance06=planAppearance;planAppearance=function(){appearance06();const img=$('#plan-image'),f=activePlan();if(f&&planWeight!=='default')img.setAttribute('href',f.plan_url+'?weight='+planWeight);};
const geometry06=geometryNode;geometryNode=function(...args){const n=geometry06(...args),factor={thin:.65,default:1,thick:1.6}[objectWeight];if(factor!==1){for(const node of [n,...n.querySelectorAll('[stroke-width]')]){const width=node.getAttribute('stroke-width');if(width)node.setAttribute('stroke-width',Number(width)*factor);}}return n;};
const render06=renderMap;renderMap=function(full=true){render06(full);const f={thin:.65,default:1,thick:1.6}[objectWeight],byId=new Map(state.objects.map(o=>[o.id,o]));for(const [id,node] of state.mapNodes){const o=byId.get(id);if(o?.geometry.type!=='point')node.geometry.setAttribute('stroke-width',(id===state.selected?3:2)*f);}};
const down06=mapDown,up06=mapUp;mapUp=function(e){const d=state.drag,empty=d&&!d.moved&&d.kind==='pan'&&!d.id&&!state.tool&&!state.measure&&!state.setup&&!state.placingCopy;up06(e);if(empty&&(state.selected||state.draft))closeDetails(e);};
function attachmentSection(o,editing){const wrap=el('section',{class:'document-section'},el('h3',{},'Documents'));o.documents ||= [];
 o.documents.forEach((d,i)=>{const row=el('div',{class:'document-row'},el('a',{href:'/api/documents/'+d.id+'?name='+encodeURIComponent(d.name)},d.label||d.name));if(editing){const label=el('input',{value:d.label||'',maxlength:300,placeholder:'Document label','aria-label':'Document label',oninput:()=>{d.label=label.value;updateDirty();}});const file=el('input',{type:'file',accept:'.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.odt,.ods,.odp,.txt,.csv',onchange:()=>uploadDocuments(file.files,i)});row.append(label,el('label',{},'Replace document',file),el('button',{type:'button',class:'text-button',onclick:()=>{o.documents.splice(i,1);renderDocuments();updateDirty();}},'Remove'));}wrap.append(row);});
 if(editing){const file=el('input',{type:'file',multiple:true,accept:'.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.odt,.ods,.odp,.txt,.csv',onchange:()=>uploadDocuments(file.files)});wrap.append(el('label',{},'Attach Documents',file),el('p',{class:'form-hint'},'Up to 20 files, 20 MB each. Replacements attach when you save; previous files remain in history.'));}return wrap;}
function renderDocuments(){const box=$('#draft-documents');if(box&&state.draft)box.replaceChildren(attachmentSection(state.draft,true));}
async function uploadDocuments(files,index=null){if(state.busy||!state.draft)return;const list=[...files];if(index===null&&state.draft.documents.length+list.length>20){toast('Use up to 20 documents.');return;}state.busy=true;setEditorBusy(true);try{for(const file of list){if(file.size>20*1024*1024)throw Error('Choose documents up to 20 MB.');const r=await fetch('/api/documents?name='+encodeURIComponent(file.name),{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/octet-stream'},body:file}),d=await r.json();if(!r.ok)throw Error(d.error);const ref={id:d.id,name:d.name,label:index!==null?state.draft.documents[index].label:''};if(index!==null)state.draft.documents[index]=ref;else state.draft.documents.push(ref);}}catch(e){toast(e.message);}finally{state.busy=false;renderDocuments();setEditorBusy(false);updateDirty();}}
const editor06=renderEditor;renderEditor=function(){editor06();state.draft.documents ||= [];const box=el('div',{id:'draft-documents'});$('#editor-form').insertBefore(box,$('#draft-photos'));renderDocuments();};
const details06=renderDetails;renderDetails=function(){details06();const o=selectedObject();if(o&&!state.draft&&o.documents?.length)$('.detail-body').append(attachmentSection(o,false));};
function setLineWeight(kind,value){
 if(kind==='plan'){
  planWeight=value;
  planAppearance();
 }else{
  objectWeight=value;
  state.mapNodes.clear();
  $('#objects-layer').replaceChildren();
  renderMap();
 }
 try{localStorage.setItem('freia-'+kind+'-weight',value);}catch{}
}
const bind06=bindEvents;bindEvents=function(){
 bind06();
 for(const [kind,current] of [['plan',planWeight],['object',objectWeight]]){
  for(const input of $$('input[name='+kind+'-weight]')){
   input.checked=input.value===current;
   input.onchange=()=>setLineWeight(kind,input.value);
  }
 }
};
