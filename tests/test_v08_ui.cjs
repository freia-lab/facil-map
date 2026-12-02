const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const {environment}=require('./dom_stub.cjs');const env=environment(),ctx=env.context;
for(const name of ['icons','app','v03','v04','v06','v07','v08'])vm.runInContext(fs.readFileSync(path.join(__dirname,'../static/'+name+'.js'),'utf8').replace(/\ninit\(\);\s*$/,''),ctx);
const run=s=>vm.runInContext(s,ctx),value=s=>JSON.parse(run('JSON.stringify('+s+')'));
run(`state.config={width:1440,height:720,auth_mode:'demo',categories:[{id:'route',name:'Routes',color:'#b5655d',version:1,symbol:'R',aliases:[]}],floors:[{id:'ground',name:'Ground',plan_url:'/ground.svg',image_width:1180,image_height:440},{id:'upper',name:'Upper',plan_url:'/upper.svg',image_width:1180,image_height:440}],map_settings:{metres_per_pixel:.04,grid_origin:[0,0],landmarks:[]}};state.categories=new Set(['route']);state.floor='ground';state.session={username:'Test',is_admin:true};
const route={id:'cable',version:1,title:'Cable',category:'route',description:'',status:'unverified',tags:[],details:[],links:[],photos:[],documents:[],main_photo:null,icon:null,external_id:'CABLE-1',floor_id:'ground',geometry:{type:'line',points:[[100,100],[200,100],[200,200],[300,200],[400,200],[400,300]],segment_floors:['ground','ground','upper','upper','ground']}};state.objects=[route];
const map=$('#map');map.setPointerCapture=()=>{};map.hasPointerCapture=()=>false;map.releasePointerCapture=()=>{};mapPoint=e=>e.point;`);
const strokeNodes=()=>env.get('#objects-layer').querySelectorAll('polyline').filter(n=>n.getAttribute('class')==='route-stroke');
run('renderMap()');assert.deepEqual(strokeNodes().map(n=>n.getAttribute('stroke-dasharray')),['8 6','none','none']);
assert.equal(env.get('#objects-layer').querySelectorAll('.route-transition').length,2);
run("setFloorDirect('upper')");assert.deepEqual(strokeNodes().map(n=>n.getAttribute('stroke-dasharray')),['8 6','8 6','none']);assert.equal(run('visibleObjects().length'),1);assert.equal(run('matchedObjects().length'),1);
run('beginDraft(route,true)');assert.equal(env.get('#editor-form').querySelector('select[name=floor_id]'),null,'multi-floor line uses section assignments');assert.equal(run('draftIsDirty()'),false);
assert.deepEqual(env.get('#handles-layer').querySelectorAll('circle').map(n=>n.getAttribute('data-vertex')),['2','3','4']);
run("$('input[name=title]',$('#editor-form')).value='Unsaved name';");
(async()=>{
 const view=value('state.view');await run("switchFloor('ground')");assert.deepEqual(value('state.view'),view);assert.equal(run('state.draft.title'),'Unsaved name');assert.equal(run('state.base.title'),'Cable');assert.equal(run('draftIsDirty()'),true);
 assert.deepEqual(env.get('#handles-layer').querySelectorAll('circle').map(n=>n.getAttribute('data-vertex')),['0','1','2','4','5']);
 // Dragging the displayed-floor part preserves vertices exclusively on the other floor.
 run(`state.drag={kind:'object',point:[100,100],client:[0,0],geometry:clone(state.draft.geometry),moved:false};mapMove({clientX:10,clientY:10,point:[110,110]});state.drag=null;`);
 assert.deepEqual(value('state.draft.geometry.points[3]'),[300,200]);assert.deepEqual(value('state.draft.geometry.points[0]'),[110,110]);assert.deepEqual(value('state.draft.geometry.points[2]'),[210,210],'shared transition vertex moves with the displayed floor');
 const before=value('state.draft.geometry');run("startLineSection('upper')");assert.deepEqual(value('state.draft.geometry'),before);assert.equal(run('state.floor'),'upper');
 run(`$('textarea[name=description]',$('#editor-form')).value='Typed while adding a section';state.drag={kind:'pan',moved:false};mapUp({point:[500,350],pointerId:1});`);assert.equal(run('state.routeAppend.points.length'),2);assert.equal(await run('settleDraft()'),false,'unfinished sections cannot silently disappear');
 run('cancelLineSection()');assert.deepEqual(value('state.draft.geometry'),before);assert.equal(run('state.draft.title'),'Unsaved name');assert.equal(run('state.floor'),'ground');assert.equal(run('collectDraft().description'),'Typed while adding a section');
 run("startLineSection('upper');state.drag={kind:'pan',moved:false};mapUp({point:[500,350],pointerId:1});finishLineSection();");assert.equal(run('state.draft.geometry.points.length'),7);assert.equal(run('state.draft.geometry.segment_floors[5]'),'upper');
 const copy=value('makeDuplicate(state.draft)');assert.equal(copy.floor_id,'ground');assert.equal(copy.geometry.segment_floors[5],'upper');assert.equal(copy.external_id,'');
 // Geometry changes remain one conflict group and independent properties still merge.
 run(`const mine=clone(route),latest=clone(route);mine.geometry.segment_floors[1]='upper';latest.description='Other editor';const merged=mergeVersions(route,mine,latest);`);assert.deepEqual(value('merged.conflicts'),[]);assert.equal(run('merged.merged.geometry.segment_floors[1]'),'upper');assert.match(run('friendlyValue({floor_id:"ground",geometry:mine.geometry})'),/Segment floors/);
 run(`latest.geometry.points[3]=[310,210];`);assert.ok(value('mergeVersions(route,mine,latest).conflicts').includes('location'));
 // Removing an end section preserves earlier floor assignments and returns to a remaining floor.
 run('removeLastLineSection()');assert.deepEqual(value('state.draft.geometry.segment_floors'),['ground','ground','upper','upper','ground']);
 run('removeLastLineSection()');assert.deepEqual(value('state.draft.geometry.segment_floors'),['ground','ground','upper','upper']);
 run("removeLastLineSection()");assert.equal(run('state.draft.geometry.segment_floors'),undefined);assert.equal(run('state.floor'),'ground');
 // Initial drawing can cross floors several times and remains a line.
 run(`clearDraft();state.selected=null;state.tool='line';state.edit=true;state.explicitEdit=true;state.floor='ground';addDrawingPoint([100,100]);addDrawingPoint([200,100]);continueDrawingOnFloor('upper');addDrawingPoint([200,200]);continueDrawingOnFloor('ground');addDrawingPoint([300,200]);finishDrawing();`);
 assert.equal(run('state.draft.geometry.type'),'line');assert.deepEqual(value('state.draft.geometry.segment_floors'),['ground','upper','ground']);assert.equal(run('state.draft.floor_id'),'ground');
 // A line finished immediately after switching floors has no phantom empty section.
 run(`clearDraft();state.tool='line';state.floor='ground';addDrawingPoint([100,100]);addDrawingPoint([200,100]);continueDrawingOnFloor('upper');finishDrawing();`);
 assert.equal(run('state.draft.geometry.segment_floors'),undefined);assert.equal(run('state.floor'),'ground');
 // Saving an upper-floor edit keeps that displayed floor and submits all floor assignments.
 run(`clearDraft();state.floor='upper';beginDraft(route,true);$('input[name=title]',$('#editor-form')).value='Saved cable';`);
 let submitted;ctx.api=async(url,options)=>{submitted=options.body;return {...submitted,id:'cable',version:2,updated_at:'2026-11-03',updated_by:'Test'};};
 assert.equal(await run('saveDraft()'),true);assert.equal(submitted.geometry.segment_floors[2],'upper');assert.equal(run('state.floor'),'upper');
 clearTimeout(run('toastTimer'));console.log('PASS: solid/dashed swap and markers, floor-aware search, handles and movement, draft-preserving floor switches, append/cancel, duplication, geometry conflicts, multi-floor drawing and save.');
})().catch(e=>{console.error(e);process.exitCode=1;});
