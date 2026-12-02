const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const {environment}=require('./dom_stub.cjs');const env=environment(),ctx=env.context;
for(const name of ['icons','app','v03','v04','v06','v07'])vm.runInContext(fs.readFileSync(path.join(__dirname,'../static/'+name+'.js'),'utf8').replace(/\ninit\(\);\s*$/,''),ctx);
const run=s=>vm.runInContext(s,ctx),value=s=>JSON.parse(run('JSON.stringify('+s+')'));
run(`state.config={width:1440,height:720,categories:[],floors:[{id:'ground',name:'Ground',plan_url:'/old.svg',image_width:800,image_height:400,transform:[1,0,0,1,0,0]},{id:'upper',name:'Upper',plan_url:'/upper.svg',image_width:800,image_height:400,transform:[1,0,0,1,0,0]}],map_settings:{version:1,metres_per_pixel:.04,grid_origin:[0,0],landmarks:[]}};state.floor='ground';state.grid=true;state.view=[0,0,800,600];renderOverlay();`);
const labels=()=>env.get('#survey-layer').querySelector('.grid-axis-labels').querySelectorAll('text').map(n=>n.textContent);
assert.ok(labels().includes('16'));
let response=value('state.config');response.map_settings.version=2;response.floors[0]={...response.floors[0],plan_url:'/cropped.svg',image_width:500,image_height:250,transform:[1,0,0,1,176,126]};
ctx.api=async url=>{assert.equal(url,'/config');return response;};
(async()=>{
 const view=value('state.view');await run('refreshLayers()');
 assert.equal(env.get('#plan-image').getAttribute('href'),'/cropped.svg');
 assert.ok(!labels().includes('16'),'plan-only refresh redraws grid even when no objects/layers changed');
 assert.ok(labels().includes('4'),'partial first column remains labelled after a footprint crop');
 assert.ok(labels().includes('C'),'partial first row remains labelled after a footprint crop');
 assert.deepEqual(value('state.view'),view,'passive update preserves camera');
 assert.equal(run('zone([200,150])'),'D5','cropping does not renumber existing physical zones');
 run(`state.setup={...clone(state.config.map_settings),grid_origin:[100,100],metres_per_pixel:.02,replacement:{floor_id:'ground',plan_url:'/draft.svg',image_width:400,image_height:200,transform:[1,0,0,1,176,126]}};renderOverlay();`);
 assert.equal(run('metric()'),.02,'preview uses draft calibration');
 assert.equal(run('zone([200,150])'),'A2','preview uses draft grid anchor');
 run('abandonSetup()');assert.equal(run('metric()'),.04);assert.equal(run('zone([200,150])'),'D5');
 // A cropped edge cell retains its fixed centre; the bar clips any offscreen part.
 const col=env.get('#survey-layer').querySelector('.grid-axis-labels').querySelectorAll('text').find(n=>n.textContent==='4');
 assert.equal(Number(col.getAttribute('x')),175);
 const before=labels();response={...response,map_settings:{...response.map_settings,version:3,metres_per_pixel:.02}};await run('refreshLayers()');assert.notDeepEqual(labels(),before,'calibration-only updates redraw labels');
 run("setFloorDirect('upper')");const upper=labels();run("setFloorDirect('ground')");assert.notDeepEqual(labels(),upper,'floor switch uses each updated footprint');
 clearTimeout(run('toastTimer'));console.log('PASS: live plan-only and calibration refresh, cropped edge labels, draft preview/cancel, stable grid identities and camera, floor-specific footprint.');
})().catch(e=>{console.error(e);process.exitCode=1;});
