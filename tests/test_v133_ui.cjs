const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const {environment}=require('./dom_stub.cjs'),env=environment(),ctx=env.context;ctx.document.body=ctx.document.root;
for(const name of ['icons','app','v03','v04','v06','v07','v08','v081','v09','v10','v11','v12'])vm.runInContext(fs.readFileSync(path.join(__dirname,'../static/'+name+'.js'),'utf8').replace(/\ninit\(\);\s*$/,''),ctx);
const run=s=>vm.runInContext(s,ctx);
run(`state.config={auth_mode:'accounts'};state.session={username:'owner'};const dialog=el('dialog',{id:'photo-dialog'},el('button',{id:'photo-close',class:'icon-button'},'×'),el('img',{id:'photo-full'}),el('p',{id:'photo-caption'}));document.body.append(dialog);preparePhotoViewer();prepareDialogLayout(dialog);preparePhotoViewer();const object={photos:[{id:'a',caption:'First'},{id:'b',caption:'Main'},{id:'c',caption:'Third'}],main_photo:'b'};openGallery(object,0);`);
assert.equal(run('dialog.open'),true);assert.equal(run("dialog.querySelectorAll('.photo-stage').length"),1);
assert.ok(run("dialog.children[0].querySelector('#photo-counter')"));assert.equal(run("dialog.querySelectorAll('#photo-counter').length"),1);
assert.equal(env.get('#photo-prev').disabled,true);assert.equal(env.get('#photo-next').disabled,false);
assert.equal(env.get('#photo-counter').textContent,'1 / 3');assert.equal(env.get('#photo-caption').textContent,'Main');
run("document.querySelector('#photo-next').onclick()");assert.equal(env.get('#photo-counter').textContent,'2 / 3');assert.equal(env.get('#photo-caption').textContent,'First');
run('moveGallery(1);moveGallery(1)');assert.equal(env.get('#photo-counter').textContent,'3 / 3');assert.equal(env.get('#photo-next').disabled,true);
run("document.querySelector('#photo-prev').onclick()");assert.equal(env.get('#photo-counter').textContent,'2 / 3');
run('state.session={username:"different"};showGalleryPhoto()');assert.equal(run('photoViewer'),null);assert.equal(run('dialog.open'),false,'identity changes still close the viewer');
console.log('PASS: side-arrow navigation, header counter, first/last boundaries, selected main-photo ordering and identity-change closure.');

const value=s=>JSON.parse(run('JSON.stringify('+s+')'));
run(`
 const detailsList=propertyRowEditor('details','value',[{label:'Range | limit',value:'First line\\nSecond line'}]);
 const linkList=propertyRowEditor('links','url',[{label:'Manual',url:'/docs/manual.pdf'}]);
 const editorForm=el('form',{id:'editor-form'},
  el('input',{name:'title',value:'Compressor'}),el('input',{name:'category',value:'air'}),
  el('textarea',{name:'description'}),el('input',{name:'tags'}),detailsList,linkList);
 document.body.append(editorForm);
 state.draft={};updateDirty=()=>{};
`);
assert.deepEqual(value('collectDraft().details'),[{label:'Range | limit',value:'First line\nSecond line'}]);
assert.deepEqual(value('collectDraft().links'),[{label:'Manual',url:'/docs/manual.pdf'}]);
run(`$('.property-entry-value',linkList).value='//example.org/manual';`);
assert.throws(()=>run('collectDraft()'),/Check links row 1/);
run(`
 $('.property-entry-value',linkList).value='https://example.org/manual';
 const pastedLinks=$('.property-paste-input',linkList);
 const addPasted=$('button',$('.property-paste',linkList));
 pastedLinks.value='Guide | /guide.pdf\\nMap | https://example.org/map?a=1|2';
`);
assert.throws(()=>run('collectDraft()'),/Add or clear the pasted links/);
run('addPasted.onclick()');
assert.deepEqual(value('collectDraft().links'),[
 {label:'Manual',url:'https://example.org/manual'},
 {label:'Guide',url:'/guide.pdf'},
 {label:'Map',url:'https://example.org/map?a=1|2'}
]);
run(`pastedLinks.value='Valid | /file\\nBad | local path';addPasted.onclick();`);
assert.equal(run("$$('.property-entry',linkList).length"),3,'invalid bulk paste adds no rows');
run(`pastedLinks.value='';$('button',$('.property-entry',linkList)).onclick();`);
assert.deepEqual(value('collectDraft().links.map(row=>row.label)'),['Guide','Map']);
console.log('PASS: structured details and links, multiline values, address validation, atomic bulk paste and removal.');

run(`
 const searchSection=el('div',{class:'search-section'}),footer=el('div',{class:'sidebar-footer'});
 const sidebar=el('aside',{class:'left-panel'},searchSection,footer);
 sidebar.clientHeight=640;searchSection.offsetHeight=90;footer.offsetHeight=50;
 const layerActions=el('div',{class:'layer-actions'});
 document.body.append(sidebar,layerActions);
 state.config.categories=[{id:'air'},{id:'power'}];
 state.categories=new Set(['air']);
 const layerTree=$('#categories');layerTree.scrollHeight=180;
 updateLayerList();
`);
assert.equal(env.get('#layer-list-toggle').hidden,true);
run('layerTree.scrollHeight=300;updateLayerList()');
assert.equal(env.get('#layer-list-toggle').hidden,false);
assert.equal(env.get('#layer-list-toggle').getAttribute('aria-expanded'),'false');
assert.equal(env.get('#layer-visibility-count').textContent,'1 of 2 visible');
assert.equal(run('layerTree.classList.contains("layer-list-collapsed")'),true);
run('layerListOpen=true;updateLayerList()');
assert.equal(env.get('#layer-list-toggle').getAttribute('aria-expanded'),'true');
assert.equal(run('layerTree.style.maxHeight'),'210px');
assert.deepEqual(value('[...state.categories]'),['air']);
console.log('PASS: short layer trees stay visible, long trees collapse and reopening preserves visibility choices.');
