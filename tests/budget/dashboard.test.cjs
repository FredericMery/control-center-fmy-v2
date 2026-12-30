const assert=require('node:assert/strict'),test=require('node:test'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
const React=require('react'),{renderToStaticMarkup}=require('react-dom/server');
const root=path.join(__dirname,'../../');
function load(file,imports={},extra=''){
 const source=fs.readFileSync(path.join(root,file),'utf8')+extra;
 const module={exports:{}};
 const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
 new Function('module','exports','require',code)(module,module.exports,id=>Object.hasOwn(imports,id)?imports[id]:require(id));
 return module.exports;
}
const css=new Proxy({}, {get:(_,key)=>String(key)});
const {DailyChart}=load('app/dashboard/budget/page.tsx',{'next/navigation':{},'@/store/authStore':{},'@/lib/budget/access':{},'@/lib/auth/clientSession':{},'./budget.module.css':{__esModule:true,default:css}},'\nexport { DailyChart };');
test('90 days preserve one accessible selectable bar per day, with bounded date input',()=>{
 const days=Array.from({length:90},(_,i)=>({date:new Date(Date.UTC(2026,0,i+1)).toISOString().slice(0,10),total:i===0?-1:i===1?2:0}));
 const html=renderToStaticMarkup(React.createElement(DailyChart,{days,from:days[0].date,to:days[89].date,label:'OpenAI',onSelect:()=>{}}));
 assert.equal((html.match(/aria-haspopup="dialog"/g)||[]).length,90);
 assert.match(html,/refundBar/);assert.match(html,/realBar/);assert.match(html,/zeroBar/);
 assert.match(html,/value="2026-01-01"/);assert.match(html,/value="2026-03-31"/);
 assert.doesNotMatch(html,/NaN|Infinity/);
});
test('real official route denies missing or foreign user before provider request',async()=>{
 const access=load('lib/budget/access.ts'),owner=fs.readFileSync(path.join(root,'lib/budget/access.ts'),'utf8').match(/BUDGET_OWNER_ID = '([^']+)'/)[1];
 let uid=null,calls=0;
 const {GET}=load('app/api/budget/openai/route.ts',{'next/server':{NextResponse:{json:(data,opts)=>({data,status:opts.status,headers:opts.headers})}},'@/lib/auth/serverAuth':{getUserIdFromRequest:async()=>uid},'@/lib/budget/access':access,'@/lib/budget/openaiCosts':{parseModuleKeyMap:()=>({}),fetchProjectCosts:async()=>{calls++;return {status:'connected'};}}});
 const req={nextUrl:new URL('https://example.test/api/budget/openai?days=30')};
 assert.equal((await GET(req)).status,401);uid='another-user';assert.equal((await GET(req)).status,403);assert.equal(calls,0);
 const oldKey=process.env.OPENAI_BUDGET_ADMIN_KEY,oldProject=process.env.OPENAI_BUDGET_PROJECT_ID;
 try{process.env.OPENAI_BUDGET_ADMIN_KEY='mock';process.env.OPENAI_BUDGET_PROJECT_ID='proj_mock';uid=owner;assert.equal((await GET(req)).status,200);assert.equal(calls,1);}finally{if(oldKey===undefined)delete process.env.OPENAI_BUDGET_ADMIN_KEY;else process.env.OPENAI_BUDGET_ADMIN_KEY=oldKey;if(oldProject===undefined)delete process.env.OPENAI_BUDGET_PROJECT_ID;else process.env.OPENAI_BUDGET_PROJECT_ID=oldProject;}
});
