'use strict';
Object.assign(state,{drawingFloors:[],routeAppend:null});

function setLineFloors(object,ids){
 object.floor_id=ids[0]||object.floor_id||state.floor;
 if(new Set(ids).size>1)object.geometry.segment_floors=ids.slice();else delete object.geometry.segment_floors;
}
function preserveLineForm(){try{state.draft=collectDraft();return true;}catch(e){toast(e.message);return false;}}
function finishLineEdit(){renderEditor();renderMap();updateToolbar();updateDirty();}
function visitLineFloor(id){if(!preserveLineForm())return;state.activeVertex=null;setFloorDirect(id);finishLineEdit();}
function changeSegmentFloors(start,end,floor){
 if(state.busy||state.routeAppend||!preserveLineForm())return;
 const ids=lineFloors(state.draft.geometry,state.draft.floor_id).slice();
 for(let i=start;i<end;i++)ids[i]=floor;
 setLineFloors(state.draft,ids);setFloorDirect(floor);finishLineEdit();
}

function continueDrawingOnFloor(id){
 if(state.tool!=='line'||!floorList().some(f=>f.id===id))return;
 if(state.drawing.length<2){toast('Draw at least two points before changing floors.');return;}
 state.hover=null;setFloorDirect(id);updateToolbar();renderMap();
}
function addDrawingPoint(p){
 if(!inPlan(p)){toast('Place the line inside the plan.');return;}
 if(state.drawing.length>=500){toast('Use up to 500 vertices per line.');return;}
 if(state.drawing.length&&dist(state.drawing[state.drawing.length-1],p)<.0001){toast('Choose a different point. Floor changes share the last vertex.');return;}
 if(!state.drawing.length)state.drawingFloors=[];else state.drawingFloors.push(state.floor);
 state.drawing.push(p);state.hover=null;renderMap();updateToolbar();
}

function startLineSection(floor){
 if(state.busy||state.routeAppend||!preserveLineForm())return;
 const points=state.draft.geometry.points;
 if(points.length>=500){toast('Use up to 500 vertices per line.');return;}
 state.routeAppend={floor_id:floor,previousFloor:state.floor,points:[points[points.length-1].slice()],hover:null};
 state.measure=false;state.measurePoints=[];state.tool=null;state.drawing=[];state.hover=null;
 setFloorDirect(floor);for(const control of $$('input,select,button',$('#editor-form').querySelector('.geometry-editor')))control.disabled=true;updateToolbar();renderMap();
}
function finishLineSection(){
 const pending=state.routeAppend;if(!pending||state.busy)return false;
 if(pending.points.length<2){toast('Add a point on this floor, or cancel the section.');return false;}
 if(!preserveLineForm())return false;
 const d=state.draft,ids=lineFloors(d.geometry,d.floor_id).slice();
 d.geometry.points.push(...pending.points.slice(1).map(p=>p.slice()));ids.push(...pending.points.slice(1).map(()=>pending.floor_id));
 setLineFloors(d,ids);state.routeAppend=null;finishLineEdit();return true;
}
function cancelLineSection(){
 const pending=state.routeAppend;if(!pending||state.busy)return;
 state.routeAppend=null;state.hover=null;setFloorDirect(pending.previousFloor);
 // Keep the form DOM so even incomplete text typed during placement is retained.
 const section=$('#editor-form').querySelector('.line-sections');if(section)section.hidden=false;
 setEditorBusy(false);updateToolbar();renderMap();updateDirty();
}

function removeLastLineSection(){
 if(state.routeAppend||state.busy||!preserveLineForm())return;
 const d=state.draft,parts=lineParts(d.geometry,d.floor_id);if(parts.length<2)return;
 const last=parts[parts.length-1],ids=lineFloors(d.geometry,d.floor_id).slice(0,last.start);
 d.geometry.points=d.geometry.points.slice(0,last.start+1);setLineFloors(d,ids);
 if(!onCurrentFloor(d))setFloorDirect(d.floor_id);finishLineEdit();
}

const dirty08=draftIsDirty;
draftIsDirty=function(){return Boolean(state.routeAppend?.points.length>1)||dirty08();};
const settle08=settleDraft;
settleDraft=async function(...args){if(state.routeAppend){toast('Finish or cancel the new line section first.');return false;}return settle08(...args);};
const clear08=clearDraft;
clearDraft=function(){state.routeAppend=null;state.drawingFloors=[];clear08();};
const choose08=chooseTool;
chooseTool=function(tool){if(state.routeAppend){toast('Finish or cancel the new line section first.');return;}return choose08(tool);};
const finish08=finishDrawing;
finishDrawing=function(){
 if(state.routeAppend)return finishLineSection();
 const line=state.tool==='line',ids=state.drawingFloors.slice();
 finish08();
 if(line&&state.draft&&state.draft.geometry.type==='line'&&ids.length===state.draft.geometry.points.length-1){setLineFloors(state.draft,ids);state.drawingFloors=[];if(!onCurrentFloor(state.draft))setFloorDirect(state.draft.floor_id);finishLineEdit();}
};
const save08=saveDraft;
saveDraft=async function(event){if(state.routeAppend&&!finishLineSection()){event?.preventDefault();return false;}return save08(event);};
const duplicate08=makeDuplicate;
makeDuplicate=function(o){const d=duplicate08(o);if(multiFloorLine(o))d.floor_id=lineFloors(d.geometry,o.floor_id)[0];return d;};

const switch08=switchFloor;
switchFloor=async function(id,anchor){
 if(state.routeAppend){$('#floor-select').value=state.floor;toast('Finish or cancel the new line section before switching floors.');return;}
 if(state.tool==='line'&&state.drawing.length>=2)return continueDrawingOnFloor(id);
 if(multiFloorLine(state.draft)){visitLineFloor(id);return;}
 if(!state.draft&&multiFloorLine(selectedObject())){setFloorDirect(id);renderDetails();updateToolbar();return;}
 return switch08(id,anchor);
};
const select08=selectObject;
selectObject=async function(o,...args){if(state.draft?.id===o.id&&multiFloorLine(state.draft))return true;return select08(o,...args);};

const down08=mapDown,move08=mapMove,up08=mapUp;
mapDown=function(e){
 down08(e);
 if(!state.drag)return;
 if(state.routeAppend){state.drag.kind='pan';state.drag.id=null;return;}
 const section=e.target.closest('[data-route-floor]');
 if(state.draft?.geometry.type==='line'&&section&&section.getAttribute('data-route-floor')!==state.floor){state.drag.kind='pan';state.drag.id=state.draft.id;}
};
mapMove=function(e){
 const drag=state.drag,d=state.draft;
 if(drag&&d&&multiFloorLine(d)&&(drag.kind==='vertex'||drag.kind==='object')&&!state.placingCopy){
  if(Math.hypot(e.clientX-drag.client[0],e.clientY-drag.client[1])>4)drag.moved=true;
  if(drag.moved){
   const p=mapPoint(e),g=clone(drag.geometry),object={geometry:g,floor_id:d.floor_id};
   const indexes=g.points.map((_,i)=>i).filter(i=>routeVertexOnFloor(object,i));
   if(drag.kind==='vertex'){if(indexes.includes(drag.index))g.points[drag.index]=clamp(p);}
   else{
    const pts=indexes.map(i=>g.points[i]);
    if(pts.length){const dx=Math.max(editBounds()[0]-Math.min(...pts.map(q=>q[0])),Math.min(editBounds()[2]-Math.max(...pts.map(q=>q[0])),p[0]-drag.point[0]));const dy=Math.max(editBounds()[1]-Math.min(...pts.map(q=>q[1])),Math.min(editBounds()[3]-Math.max(...pts.map(q=>q[1])),p[1]-drag.point[1]));for(const i of indexes)g.points[i]=[g.points[i][0]+dx,g.points[i][1]+dy];}
   }
   d.geometry=g;$('#map').classList.add('dragging');renderMap();updateDirty();
  }
  state.pointer=mapPoint(e);renderOverlay();return;
 }
 move08(e);
 if(state.routeAppend){state.routeAppend.hover=clamp(mapPoint(e));renderMap(false);}
};
function releaseLinePointer(e){state.drag=null;$('#map').classList.remove('dragging');if($('#map').hasPointerCapture(e.pointerId))$('#map').releasePointerCapture(e.pointerId);}
mapUp=function(e){
 const drag=state.drag;
 if(state.routeAppend){
  releaseLinePointer(e);
  if(drag&&!drag.moved){const p=mapPoint(e),pending=state.routeAppend;if(!inPlan(p)){toast('Place the line inside the plan.');return;}if(dist(pending.points[pending.points.length-1],p)<.0001)return;if(state.draft.geometry.points.length+pending.points.length-1>=500){toast('Use up to 500 vertices per line.');return;}pending.points.push(p);pending.hover=null;renderMap();updateDirty();}return;
 }
 if(state.tool==='line'&&drag&&!drag.moved&&drag.kind==='pan'){releaseLinePointer(e);addDrawingPoint(mapPoint(e));return;}
 if(state.draft?.id===drag?.id&&multiFloorLine(state.draft)&&!drag.moved){releaseLinePointer(e);return;}
 up08(e);
};

const render08=renderMap;
renderMap=function(full=true){
 render08(full);
 $('#draft-layer').querySelector('.route-preview')?.remove();
 if(!state.routeAppend||!state.draft)return;
 const d=state.draft,pending=state.routeAppend,group=svgEl('g',{class:'route-preview','pointer-events':'none'}),color=category(d.category).color;
 if(!onCurrentFloor(d))group.append(geometryNode({...d.geometry,segment_floors:lineFloors(d.geometry,d.floor_id)},color,true,true));
 const points=pending.points.map(p=>p.slice());if(pending.hover)points.push(pending.hover);
 if(points.length>1)group.append(geometryNode({type:'line',points},color,true,true));
 for(const p of pending.points)group.append(svgEl('circle',{cx:p[0],cy:p[1],r:5*screenUnit(),fill:'white',stroke:color,'stroke-width':2,'vector-effect':'non-scaling-stroke'}));
 $('#draft-layer').append(group);
};

function lineAdvanced(d){
 const box=el('details',{class:'geometry-editor'},el('summary',{},'Advanced · Position and geometry'));
 box.append(el('p',{class:'form-hint'},'Pixels from the grid anchor (0, 0). Edit the displayed floor’s vertices. Shared transition vertices also move the adjoining endpoint on the other floor. “Next floor” assigns the segment leaving a vertex.'));
 const dx=el('input',{type:'number',step:'any',value:0,'aria-label':'Move floor vertices by X'}),dy=el('input',{type:'number',step:'any',value:0,'aria-label':'Move floor vertices by Y'});
 box.append(el('div',{class:'geometry-move'},labelField('Move ΔX',dx),labelField('Move ΔY',dy),el('button',{type:'button',class:'secondary',onclick:()=>{
  if(state.routeAppend||!preserveLineForm())return;const g=clone(state.draft.geometry),x=Number(dx.value),y=Number(dy.value);
  g.points=g.points.map((p,i)=>routeVertexOnFloor(state.draft,i)?[p[0]+x,p[1]+y]:p);
  if(!dx.value.trim()||!dy.value.trim()||!geometryValid(g)){toast('Enter a move that keeps the line inside the plan.');return;}
  state.draft.geometry=g;state.placingCopy=false;dx.value=dy.value=0;renderMap();updateDirty();
 }},'Move displayed-floor vertices')));
 const ids=lineFloors(d.geometry,d.floor_id),vertices=el('div',{class:'route-vertices'});
 d.geometry.points.forEach((p,i)=>{
  const vertex=el('fieldset',{class:'route-vertex'},el('legend',{},'Vertex '+(i+1)));
  const coordinates=el('div',{class:'route-coordinates'});
  const editable=routeVertexOnFloor(d,i);
  displayPoint(p).forEach((value,j)=>{
   const axis=j?'Y':'X';
   const input=el('input',{
    type:'number',step:'any',value,disabled:!editable,
    'data-coordinate':i+','+j,'data-route-vertex':i,'aria-label':'Vertex '+(i+1)+' '+axis,
    onfocus:()=>{state.activeVertex=i;renderOverlay();},
    onchange:()=>{
     if(!routeVertexOnFloor(state.draft,i)||state.routeAppend)return;
     const g=clone(state.draft.geometry);
     g.points[i][j]=Number(input.value)+coordinateOrigin()[j];
     if(!input.value.trim()||!geometryValid(g)){
      toast('Enter valid coordinates inside the plan.');
      input.value=displayPoint(state.draft.geometry.points[i])[j];
      return;
     }
     state.draft.geometry=g;state.placingCopy=false;renderMap();updateDirty();
    }
   });
   coordinates.append(labelField(axis+' (px)',input));
  });
  vertex.append(coordinates);
  if(i<ids.length){
   const select=el('select',{'aria-label':'Segment '+(i+1)+' floor',onchange:e=>changeSegmentFloors(i,i+1,e.target.value)});
   select.append(...floorList().map(f=>el('option',{value:f.id},f.name)));
   select.value=ids[i];
   vertex.append(labelField('Next floor',select));
  }else{
   vertex.append(el('span',{class:'route-end'},'End of line'));
  }
  vertices.append(vertex);
 });
 box.append(vertices);
 return box;
}

const details08=renderDetails;
renderDetails=function(){details08();const o=selectedObject();if(!state.draft&&multiFloorLine(o))$('.detail-body').prepend(el('p',{class:'route-legend'},'Solid: this floor · Dashed: other floor · ↕: floor transition'));};

const editor08=renderEditor;
renderEditor=function(){
 editor08();const d=state.draft;if(d.geometry.type!=='line')return;
 const form=$('#editor-form');form.querySelector('.geometry-editor')?.remove();
 if(multiFloorLine(d))$('select[name=floor_id]',form)?.parentNode.remove();
 const section=el('section',{class:'line-sections'},el('h3',{},'Line sections'));
 if(multiFloorLine(d)){
  section.append(el('p',{class:'route-legend'},'Solid: this floor · Dashed: other floor · ↕: floor transition'));
  const parts=lineParts(d.geometry,d.floor_id);
  parts.forEach((part,i)=>{
   const select=el('select',{'aria-label':'Section '+(i+1)+' floor',onchange:e=>changeSegmentFloors(part.start,part.end,e.target.value)});
   select.append(...floorList().map(f=>el('option',{value:f.id},f.name)));select.value=part.floor_id;
   section.append(el('div',{class:'line-section-row'},el('span',{},'Section '+(i+1)+' · '+(part.start+1)+'–'+(part.end+1)),select,el('button',{type:'button',class:'text-button',onclick:()=>visitLineFloor(part.floor_id)},part.floor_id===state.floor?'Editing':'Edit on floor')));
  });
  section.append(el('button',{type:'button',class:'text-button',onclick:removeLastLineSection},'Remove last section'));
 }
 const lastFloor=lineFloors(d.geometry,d.floor_id).slice(-1)[0],next=floorList().find(f=>f.id!==lastFloor)?.id||lastFloor;
 const destination=el('select',{'aria-label':'Continue line on floor'});destination.append(...floorList().map(f=>el('option',{value:f.id},f.name)));destination.value=next;
 section.append(el('p',{class:'form-hint'},'Continue from the last vertex on this or another floor. Finish the section, then save the whole object.'),el('div',{class:'line-continue'},destination,el('button',{type:'button',class:'secondary',onclick:()=>startLineSection(destination.value)},'Continue line')));
 form.insertBefore(section,form.querySelector('.geometry-editor')||$('#draft-documents'));
 form.insertBefore(lineAdvanced(d),$('#draft-documents'));
 if(state.routeAppend)section.hidden=true;
};
const busy08=setEditorBusy;
setEditorBusy=function(busy){busy08(busy);if(!busy&&state.draft?.geometry.type==='line')for(const input of $$('[data-route-vertex]'))input.disabled=!routeVertexOnFloor(state.draft,Number(input.getAttribute('data-route-vertex')));};

const toolbar08=updateToolbar;
updateToolbar=function(){
 toolbar08();const button=$('#continue-line-floor');button.hidden=state.tool!=='line';button.disabled=state.drawing.length<2;
 const other=state.config&&floorList().find(f=>f.id!==state.floor);button.textContent='Continue on '+(other?.name||'another floor');
 $('#finish-btn').textContent=state.routeAppend?'Finish section':'Finish shape';
 $('#cancel-draw-btn').textContent=state.routeAppend?'Cancel section':'Cancel';
 if(state.tool==='line')$('#drawing-help').textContent='Click line vertices. Continue on another floor at the last vertex, or finish the whole line. Escape cancels.';
 if(state.routeAppend){$('#finish-btn').hidden=false;$('#cancel-draw-btn').hidden=false;$('#drawing-help').hidden=false;$('#drawing-help').textContent='Adding a section on '+floorName(state.routeAppend.floor_id)+'. Click vertices, then Finish section. Escape cancels this section.';$('#map').classList.add('drawing');}
 $('#drawing-actions').hidden=$('#cancel-draw-btn').hidden;
};
const bind08=bindEvents;
bindEvents=function(){
 $('#drawing-actions').prepend(el('button',{id:'continue-line-floor',type:'button',hidden:true,onclick:()=>{const other=floorList().find(f=>f.id!==state.floor);if(other)continueDrawingOnFloor(other.id);}},'Continue on another floor'));
 bind08();
 const cancel=$('#cancel-draw-btn').onclick;$('#cancel-draw-btn').onclick=()=>{if(state.routeAppend)return cancelLineSection();state.drawingFloors=[];cancel();};
 document.addEventListener('keydown',e=>{
  if(e.target.closest('input,textarea,select,dialog'))return;
  if(e.key==='Escape'){if(state.routeAppend)cancelLineSection();if(!state.tool)state.drawingFloors=[];}
  if(e.key==='Enter'&&state.routeAppend){e.preventDefault();finishLineSection();}
 });
};

