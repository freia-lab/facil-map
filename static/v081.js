'use strict';
let pointSymbols=true,releases=null;
try{pointSymbols=localStorage.getItem('freia-point-symbols')!=='false';}catch{}
function syncFloorToggle(){
 if(!state.config)return;const floors=floorList(),current=floors.find(f=>f.id===state.floor),other=floors.find(f=>f.id!==state.floor),button=$('#floor-toggle');
 button.textContent=(current?.name||state.floor)+' ⇄';button.title='Switch to '+(other?.name||'another floor');button.setAttribute('aria-label','Displayed floor: '+(current?.name||state.floor)+'. '+button.title);button.setAttribute('aria-pressed',String(state.floor===floors[1]?.id));
}
async function toggleFloor(){
 if(state.busy)return;
 if(state.setup){toast('Finish or cancel Map setup first.');return;}
 const other=floorList().find(f=>f.id!==state.floor);if(!other)return;
 const button=$('#floor-toggle');button.disabled=true;
 try{await switchFloor(other.id,button);}finally{button.disabled=false;syncFloorToggle();}
}
const floor081=setFloorDirect;setFloorDirect=function(...args){floor081(...args);syncFloorToggle();};
function pointAppearance(node,u){
 const disc=node.querySelector('.point-disc'),glyph=node.querySelector('.point-glyph'),halo=node.querySelector('.point-halo'),hit=node.querySelector('.point-hit');
 if(!disc)return;const factor={thin:.65,default:1,thick:1.6}[objectWeight];
 disc.setAttribute('r',(pointSymbols?14.75:5)*u);disc.setAttribute('stroke-width',(pointSymbols?2.5:1.5)*factor);disc.setAttribute('stroke-dasharray',pointSymbols?'inherit':'none');
 if(glyph)glyph.setAttribute('display',pointSymbols?'':'none');if(halo)halo.setAttribute('r',(pointSymbols?22:11)*u);if(hit)hit.setAttribute('r',16*u);
}
const geometry081=geometryNode;geometryNode=function(...args){const node=geometry081(...args);if(args[0].type==='point')pointAppearance(node,screenUnit());return node;};
const scale081=updatePointScale;updatePointScale=function(node,o,u,selected){scale081(node,o,u,selected);if(o.geometry.type==='point'){pointAppearance(node.geometry,u);}};
function togglePointSymbols(){pointSymbols=!pointSymbols;try{localStorage.setItem('freia-point-symbols',String(pointSymbols));}catch{}$('#symbols-btn').setAttribute('aria-pressed',String(pointSymbols));renderMap();}
async function openChangelog(){
 const dialog=$('#changelog-dialog'),body=$('#changelog-content');if(!dialog.open)dialog.showModal();body.replaceChildren(el('p',{},'Loading release history…'));
 try{
  if(!releases){const response=await fetch('/releases.json',{credentials:'same-origin'});if(!response.ok)throw Error('Could not load release history. Close this panel and try again.');releases=await response.json();}
  body.replaceChildren(...releases.map(r=>el('section',{class:'release-entry'},el('h3',{},'v'+r.version),el('time',{datetime:r.date},r.date),el('ul',{},...r.changes.map(c=>el('li',{},c))))));
 }catch(e){body.replaceChildren(el('p',{class:'error'},e.message));}
}
const bind081=bindEvents;bindEvents=function(){
 bind081();const group=$('#floor-toggle').parentNode;group.classList.add('floor-controls');group.insertBefore($('#setup-btn'),$('#edit-status'));
 $('#floor-toggle').onclick=toggleFloor;
 $('.toolbar-actions').insertBefore(el('button',{id:'symbols-btn',class:'small-button',type:'button','aria-pressed':String(pointSymbols),title:'Show symbols inside point markers',onclick:togglePointSymbols},'Symbols'),$('#labels-btn'));
 $('#version-btn').onclick=openChangelog;$('#changelog-close').onclick=()=>$('#changelog-dialog').close();
};
