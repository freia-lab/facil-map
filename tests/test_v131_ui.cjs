const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const {environment}=require('./dom_stub.cjs'),env=environment(),ctx=env.context;ctx.document.body=ctx.document.root;
for(const name of ['icons','app','v03','v04','v06','v07','v08','v081','v09','v10','v11','v12'])vm.runInContext(fs.readFileSync(path.join(__dirname,'../static/'+name+'.js'),'utf8').replace(/\ninit\(\);\s*$/,''),ctx);
const run=s=>vm.runInContext(s,ctx);
const partial=run(`backupStatusText({enabled:true,last_snapshot:'2026-11-25T08:00:00Z',last_success:null,warning:'Database snapshot saved, but 2 referenced photo(s) are missing.',missing_photos:2})`);
assert.match(partial,/Latest database snapshot/);assert.match(partial,/No complete backup yet/);assert.match(partial,/2 referenced photo/);assert.match(partial,/saved separately/);
const prior=run(`backupStatusText({enabled:true,last_snapshot:'2026-11-25T08:00:00Z',last_success:'2026-11-24T08:00:00Z',warning:'Missing photos; complete backups protected.'})`);
assert.match(prior,/Last complete backup/);assert.match(prior,/complete backups protected/);assert.match(prior,/\n/);
const normal=run(`backupStatusText({enabled:true,last_snapshot:'2026-11-25T08:00:00Z',last_success:'2026-11-25T08:00:00Z',warning:null,error:null})`);
assert.doesNotMatch(normal,/No complete backup yet/);assert.match(run(`backupStatusText({enabled:false})`),/not running/);
(async()=>{
 run(`state.session={username:'admin',is_admin:true};api=async()=>({enabled:true,last_snapshot:'2026-11-25T08:00:00Z',last_success:null,warning:'1 photo missing',missing_photos:1});`);
 await run('refreshBackupStatus()');assert.equal(env.get('#backup-status').hidden,false);assert.ok(env.get('#backup-status').classList.contains('backup-warning'));
 run(`api=async()=>({enabled:true,last_snapshot:'2026-11-25T09:00:00Z',last_success:'2026-11-25T09:00:00Z',warning:null});`);
 await run('refreshBackupStatus()');assert.equal(env.get('#backup-status').classList.contains('backup-warning'),false);
 run('state.session={username:"editor",is_admin:false}');await run('refreshBackupStatus()');assert.equal(env.get('#backup-status').hidden,true);
 console.log('PASS: Settings distinguishes incomplete snapshots from complete backups, shows warnings/counts, clears recovered warnings and restricts status to admins.');
})().catch(e=>{console.error(e);process.exitCode=1;});
