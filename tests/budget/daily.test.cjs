const assert=require('node:assert/strict');
const test=require('node:test');
const fs=require('node:fs');
const ts=require('typescript');
const path=require('node:path');
function load(p){const src=fs.readFileSync(path.join(__dirname,'../../',p),'utf8'),mod={exports:{}};new Function('module','exports',ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(mod,mod.exports);return mod.exports;}
const {dailyReport,parisDay,parisMidnight,moduleFor}=load('lib/budget/daily.ts');
const {priceOpenAiUsage}=load('lib/ai/usagePricing.ts');
const row=(cost,service,module,cost_kind,created_at='2026-12-29T23:15:00Z',extra={})=>({cost_estimate:cost,service,module,cost_kind,created_at,provider:'openai',tokens_used:2,...extra});
const report=rows=>dailyReport(rows,'2026-12-29','2026-12-30');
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
test('measure, estimate with pricing, historic and sweep are separated',()=>{
 const r=report([row(4,'english:realtime',null,'measured'),row(1,'english:sweep:op',null,'estimated'),row(-1,'english:sweep-reversal:op',null,'estimated'),row(2,'responses','emails','estimated',undefined,{feature:'usage_priced_v1'}),row(5,'responses'),row(8,'english:reserve',null,'reserved')]);
 assert.equal(r.total.measured,4);assert.equal(r.total.estimated,2);assert.equal(r.total.historical,5);assert.equal(r.total.provisional,0);assert.equal(r.total.raw,11);
 assert.equal(r.days[1].details.length,4); // measured, sweep net, tagged email, unknown
});
test('unsettled legacy reserve is provisional only',()=>{
 const r=report([row(99,'english:rt-reserve:a')]);assert.equal(r.total.total,0);assert.equal(r.total.raw,99);assert.equal(r.total.provisional,99);
});
test('settled legacy reserve counted once on date of closure even when reserve outside period',()=>{
 const r=report([row(10,'english:rt-reserve:a',null,null,'2026-12-10T10:00:00Z'),row(-8,'english:rt-settle:a')]);
 assert.equal(r.total.historical,2);assert.equal(r.total.provisional,0);assert.equal(r.total.raw,-8);
 assert.equal(r.days[1].total.historical,2);
});
test('duplicate or missing sides remain provisional and data is preserved',()=>{
 const r=report([row(10,'english:rt-reserve:b'),row(10,'english:rt-reserve:b'),row(-9,'english:rt-settle:b'),row(-3,'english:rt-settle:c')]);
 assert.equal(r.total.total,0);assert.equal(r.total.provisional,8);assert.equal(r.total.raw,8);
});
test('internal zero-cost action telemetry not counted; unpriced call marked',()=>{
 const r=report([row(0,'memory_action_choice:x:y',null,null,undefined,{provider:'hippocampe'}),row(0,'audio/transcriptions','reunions','estimated',undefined,{feature:'usage_unpriced_v1'})]);
 assert.equal(r.total.calls,1);assert.equal(r.total.unpriced,1);
});
test('actual input/output/cache prices standard model rates',()=>{
 assert.equal(priceOpenAiUsage('gpt-4.1-mini',{input_tokens:1000000,output_tokens:1000000,input_tokens_details:{cached_tokens:500000}}),1.85);
 assert.equal(priceOpenAiUsage('gpt-4o-mini',{prompt_tokens:1000000,completion_tokens:1000000}),.75);
 assert.equal(priceOpenAiUsage('text-embedding-3-small',{total_tokens:1000000}),.02);
 assert.equal(priceOpenAiUsage('gpt-4.1-mini',{total_tokens:1000}),null);
 assert.equal(priceOpenAiUsage('unknown-model',{input_tokens:1000,output_tokens:10}),null);
 assert.equal(priceOpenAiUsage('gpt-4o-mini',{input_tokens:1000,output_tokens:10,input_tokens_details:{cached_tokens:2000}}),null);
});
