const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');const path=require('node:path');const ts=require('typescript');
const filename=path.resolve(__dirname,'../../lib/calendar/workspace/iphoneMultiProgress.ts');
const m={exports:{}};
new Function('require','module','exports',ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(require,m,m.exports);
const {beginSyncWatch,syncPhase,validSyncWatch,syncReturnLink,SYNC_WATCH_MS}=m.exports;
const start=Date.parse('2026-12-30T08:00:00Z');
const iso=t=>new Date(t).toISOString();
const base={connected:true,revision:1,selected:['a','b'],lastSync:iso(start-60000),catalogAt:iso(start-60000),lastAttempt:iso(start-60000),calendars:[{review:false,stale:false},{review:false,stale:false}]};
const watch=beginSyncWatch(base,start);
test('old receipt remains waiting; a catalog update is not a successful sync',()=>{
  assert.equal(syncPhase(watch,base,start+1000),'waiting');
  assert.equal(syncPhase(watch,{...base,catalogAt:iso(start+1000)},start+1500),'catalog');
  assert.equal(syncPhase(watch,{...base,lastSync:iso(start-10000)},start+1000),'waiting');
});
test('new accepted receipt is required for all selected calendars',()=>{
  const next={...base,lastSync:iso(start+2000),lastAttempt:iso(start+1000)};
  assert.equal(syncPhase(watch,next,start+3000),'success');
  assert.equal(syncPhase(watch,{...next,calendars:[{review:false,stale:false}]},start+3000),'waiting');
  assert.equal(syncPhase(watch,{...next,calendars:[{review:false,stale:true},{review:false,stale:false}]},start+3000),'waiting');
});
test('unsupported or changed settings and reviewed snapshot cannot report success',()=>{
  assert.equal(syncPhase(watch,{...base,connected:false},start+3000),'changed');
  assert.equal(syncPhase(watch,{...base,revision:2},start+3000),'changed');
  assert.equal(syncPhase(watch,{...base,lastAttempt:iso(start+1000),calendars:[{review:true,stale:false},{review:false,stale:false}]},start+3000),'review');
});
test('empty selection detects catalog but does not claim receipt of events; timeout is not success',()=>{
  const empty={...base,selected:[],calendars:[]};
  const w=beginSyncWatch(empty,start);
  assert.equal(syncPhase(w,{...empty,catalogAt:iso(start+1000)},start+2000),'detected');
  assert.equal(syncPhase(watch,base,start+SYNC_WATCH_MS),'timeout');
  assert.equal(validSyncWatch(watch,start+1000),true);
  assert.equal(validSyncWatch(watch,start+SYNC_WATCH_MS+1),false);
  assert.equal(validSyncWatch({...watch,lastSync:'bad'},start+1000),false);
});
test('callback links use the same H+ origin with no clipboard or credentials',()=>{
  const link=new URL(syncReturnLink('H+ Multi-agendas','https://example.vercel.app'));
  assert.equal(link.protocol,'shortcuts:');assert.equal(link.searchParams.get('name'),'H+ Multi-agendas');
  assert.equal(link.searchParams.get('x-success'),'https://example.vercel.app/dashboard/agenda/connecteurs#sync-progress');
  assert.equal(link.searchParams.get('x-cancel'),'https://example.vercel.app/dashboard/agenda/connecteurs#sync-cancelled');
  assert.equal(link.searchParams.has('input'),false);assert.equal(link.searchParams.has('x-error'),false);
});
