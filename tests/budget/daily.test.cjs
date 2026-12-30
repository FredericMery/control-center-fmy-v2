const assert=require('node:assert/strict');
const test=require('node:test');
const fs=require('node:fs');
const ts=require('typescript');
const path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'../../lib/budget/daily.ts'),'utf8');
const mod={exports:{}};
new Function('module','exports',ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(mod,mod.exports);
const {dailyReport,parisDay,parisMidnight,moduleFor}=mod.exports;
const row=(cost,service,module,cost_kind,created_at='2026-12-29T23:15:00Z')=>({cost_estimate:cost,service,module,cost_kind,created_at,provider:'openai',tokens_used:2});
test('Paris day and timezone DST boundaries',()=>{
 assert.equal(parisDay(new Date('2026-12-29T23:15:00Z')),'2026-12-30');
 assert.equal(parisMidnight('2026-12-30'),'2026-12-29T23:00:00.000Z');
 assert.equal(parisMidnight('2026-07-01'),'2026-06-30T22:00:00.000Z');
});
test('module tags and legacy service prefixes, no guessed module',()=>{
 assert.equal(moduleFor(row(1,'english:realtime')),'english');
 assert.equal(moduleFor(row(1,'responses','emails')),'emails');
 assert.equal(moduleFor(row(1,'responses')),'unknown');
});
test('costs measured vs estimated, net negative adjustments, no reservations',()=>{
 const r=dailyReport([row(4,'english:realtime',null,'measured'),row(1,'english:sweep',null,'estimated'),row(-1,'english:sweep-reversal',null,'estimated'),row(2,'responses','emails'),row(8,'english:reserve',null,'reserved'),row(0,'responses'),row(99,'responses',null,null,'2026-10-01T10:00:00Z')],'2026-12-29','2026-12-30');
 assert.equal(r.total.total,6); assert.equal(r.total.measured,4); assert.equal(r.total.estimated,2);
 assert.equal(r.modules.english.total,4);assert.equal(r.modules.emails.total,2);assert.equal(r.modules.unknown.zero,1);assert.equal(r.days[0].total.total,0);assert.equal(r.days[1].total.total,6);
});
test('internal zero-cost action telemetry is not an IA expenditure',()=>{
 const r=dailyReport([{...row(0,'memory_action_choice:x:y'),provider:'hippocampe'},row(0,'audio/transcriptions','reunions')],'2026-12-30','2026-12-30');
 assert.equal(r.total.calls,1);assert.equal(r.modules.reunions.zero,1);assert.equal(r.modules.unknown,undefined);
});
