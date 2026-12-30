const assert=require('node:assert/strict'),test=require('node:test'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
const m={exports:{}};
new Function('module','exports',ts.transpileModule(fs.readFileSync(path.join(__dirname,'../../lib/calendar/workspace/setupProgress.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(m,m.exports);
const {agendaSetupProgress:progress}=m.exports;
const status={connected:true,pairPending:false,lastSync:'2026-12-30T12:00Z',selected:['Famille'],activeSelectedCount:1,coveredDays:300,horizonDays:300,cadenceObserved:true,calendars:[{lastCapture:'2026-12-30T12:00Z',review:false,stale:false}]};
const state=(patch={},saved=true,dirty=false)=>progress({status:{...status,...patch},dirty},saved).map(s=>s.done);
test('setup progress confirms only stored settings and observed healthy imports',()=>{
 assert.deepEqual(state(),[true,true,true,true]);
 assert.deepEqual(state({},false),[true,true,false,true]);
 assert.deepEqual(state({connected:false}),[false,false,false,false]);
 assert.deepEqual(state({lastSync:null,cadenceObserved:false}),[true,false,true,false]);
 assert.deepEqual(state({coveredDays:30}),[true,false,true,false]);
 assert.deepEqual(state({cadenceObserved:false}),[true,true,true,false]);
 assert.deepEqual(state({calendars:[{lastCapture:'2026-12-30T12:00Z',review:false,stale:true}]}),[true,true,true,false]);
 assert.deepEqual(state({},true,true),[true,false,false,false]);
 assert.deepEqual(state({activeSelectedCount:0,calendars:[]}),[true,false,false,false]);
});
