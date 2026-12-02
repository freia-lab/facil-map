const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const {environment}=require('./dom_stub.cjs'),env=environment(),ctx=env.context;ctx.document.body=ctx.document.root;
for(const name of ['icons','app','v03','v04','v06','v07','v08','v081','v09','v10','v11','v12'])vm.runInContext(fs.readFileSync(path.join(__dirname,'../static/'+name+'.js'),'utf8').replace(/\ninit\(\);\s*$/,''),ctx);
const run=s=>vm.runInContext(s,ctx),value=s=>JSON.parse(run('JSON.stringify('+s+')'));
assert.deepEqual(value('gridLabelPositions(0,4,0,50,49,200,()=>10,4)'),[[1,75],[2,125],[3,175]]);
assert.deepEqual(value('gridLabelPositions(0,4,0,50,0,200,()=>10,4)'),[[0,25],[1,75],[2,125],[3,175]]);
assert.deepEqual(value('gridLabelPositions(0,4,0,50,24,200,()=>10,4)')[0],[0,25],'a partially clipped glyph keeps its real centre');
for(const min of [0,5,23,24,26,30,49,51,100]){
 const positions=value(`gridLabelPositions(0,6,0,50,${min},260,()=>10,4)`);
 for(const [index,middle] of positions)assert.equal(middle,(index+.5)*50);
}
run(`const close=el('button',{id:'test-close',class:'icon-button',onclick:()=>{calls++;}},'×');let calls=0;const header=el('div',{class:'dialog-heading'},el('h2',{},'History'),close),field=el('input',{name:'test',value:'keep me'}),form=el('form',{},field),dialog=el('dialog',{id:'test-dialog'},header,form);document.body.append(dialog);const original=close.onclick;prepareDialogLayout(dialog);`);
assert.equal(run('dialog.children[0]===header'),true);assert.equal(run('close.onclick===original'),true);assert.equal(run('form.querySelector("input")===field'),true);
assert.equal(run('dialog.children[1].classList.contains("dialog-scroll-body")'),true);assert.equal(run('form.parentNode===dialog.children[1]'),true);
run('close.onclick();prepareDialogLayout(dialog)');assert.equal(run('calls'),1);assert.equal(run('dialog.children.length'),2,'normalisation is idempotent');
run(`const decision=el('dialog',{id:'confirm-dialog'},el('h2',{},'Confirm'));prepareDialogLayout(decision);const password=el('dialog',{id:'password-dialog'},el('form',{},el('h2',{},'Password')));prepareDialogLayout(password);`);
assert.equal(run('decision.classList.contains("scroll-dialog")'),false);assert.equal(run('password.classList.contains("scroll-dialog")'),false,'forced-password flow retains its controls');
run(`const photoClose=el('button',{id:'photo-close',class:'icon-button',onclick:()=>{photoClosed=true;}},'×');let photoClosed=false;const photo=el('dialog',{id:'photo-dialog'},photoClose,el('img',{id:'photo-full'}));document.body.append(photo);prepareDialogLayout(photo);`);
assert.equal(run('photo.children[0].querySelector("button")===photoClose'),true);run('photoClose.onclick()');assert.equal(run('photoClosed'),true);
console.log('PASS: fixed grid cell centres/edge clipping and dialog headers preserve controls, forms, close callbacks and decision/password flows.');
