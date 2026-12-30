const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');const path=require('node:path');
const ts=require('typescript');
function load(file,overrides={}){
  const filename=path.resolve(__dirname,'../../',file),m={exports:{}};
  const source=ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  new Function('require','module','exports',source)(id=>Object.hasOwn(overrides,id)?overrides[id]:require(id),m,m.exports);return m.exports;
}
const v=load('lib/calendar/workspace/voice.ts');
test('real-time function receives only useful event fields and preserves masking',()=>{
  const result=v.voiceResult({answer:'1 RDV',mode:'ia',warnings:['incomplete'],slots:[],events:[{title:'Occupé',start:'a',end:'b',allDay:false,id:'secret-id',description:'private',location:'private'}]},'Europe/Paris');
  assert.deepEqual(result.events,[{title:'Occupé',start:'a',end:'b',allDay:false}]);assert.deepEqual(result.warnings,['incomplete']);
});
test('only completed agenda lookups are accepted, not writes or cancelled responses',()=>{
  const call={type:'function_call',name:'agenda_lookup',call_id:'call_a',arguments:'{"question":" Demain ? "}'};
  assert.deepEqual(v.lookupCalls({status:'completed',output:[call,{...call,name:'delete_event'}]}),[{callId:'call_a',question:'Demain ?'}]);
  assert.deepEqual(v.lookupCalls({status:'cancelled',output:[call]}),[]);
  assert.deepEqual(v.lookupCalls({status:'completed',output:[{...call,arguments:'not-json'}]}),[{callId:'call_a',question:''}]);
});
test('session has exactly one read/propose tool and bounded output',()=>{
  const session=v.voiceSession('mini',v.AGENDA_VOICE);
  assert.deepEqual(session.tools.map(t=>t.name),['agenda_lookup']);assert.equal(session.type,'realtime');assert.equal(session.audio.input.turn_detection.create_response,true);assert.equal(session.max_output_tokens,600);
  assert.equal(session.audio.output.voice,'marin');assert.match(session.instructions,/fr-FR/);assert.match(session.instructions,/accent métropolitain neutre/);assert.match(v.AGENDA_GREETING,/fr-FR/);assert.equal(v.VOICE_SECONDS,240);assert.equal(v.VOICE_DAILY_SESSIONS,5);
});
test('agenda voice defaults to concise natural replies without hiding uncertainty or confirmation',()=>{
  const session=v.voiceSession('mini',v.AGENDA_VOICE);
  assert.match(session.instructions,/une ou deux phrases courtes/);
  assert.match(session.instructions,/Garde ton débit de parole normal/);
  assert.match(session.instructions,/Ne commente pas tes recherches/);
  assert.match(session.instructions,/liste complète sans commentaires/);
  assert.match(session.instructions,/disponibilité n’est pas vérifiée/);
  assert.match(session.instructions,/confirmation se fait dans H\+/);
  assert.match(v.AGENDA_GREETING,/une seule phrase courte/);
  assert.equal(session.max_output_tokens,600);
});
test('call ID validation rejects arbitrary paths',()=>{
  assert.equal(v.realtimeCallId('/v1/realtime/calls/rtc_123'), 'rtc_123');
  assert.equal(v.realtimeCallId('https://x/other'),null);
});
function mockRoute({uid='user',count=0,dbError=null}={}){
  const writes=[],filters=[],scheduled=[];
  const chain={select(){return this},eq(k,val){filters.push([k,val]);return this},gte(){return this},then(resolve){return Promise.resolve({count,error:dbError}).then(resolve)},insert(row){writes.push(row);return Promise.resolve({error:dbError})}};
  const route=load('app/api/calendar/workspace/voice/route.ts',{'next/server':{after:fn=>scheduled.push(fn)},'@/lib/calendar/workspace/serverAuth':{db:{from:()=>chain},userFor:async()=>uid,json:(body,status=200)=>({body,status})},'@/lib/calendar/workspace/voice':v});
  return {route,writes,filters,scheduled};
}
const req=body=>({json:async()=>body});
test('unauthenticated requests are denied',async()=>{const {route}=mockRoute({uid:null});assert.equal((await route.POST(req({action:'start'}))).status,401);});
test('quota is checked before paying; unauthorized hangup is denied',async()=>{
  const previous=process.env.OPENAI_API_KEY;process.env.OPENAI_API_KEY='test-only';
  try{const a=mockRoute({count:5});assert.equal((await a.route.POST(req({action:'start',sdp:'v=0'}))).status,429);assert.equal(a.writes.length,0);
    const b=mockRoute();assert.equal((await b.route.POST(req({action:'stop',callId:'rtc_other'}))).status,404);assert.deepEqual(b.filters,[['user_id','user'],['service','agenda:voice-call:rtc_other']]);}finally{if(previous===undefined)delete process.env.OPENAI_API_KEY;else process.env.OPENAI_API_KEY=previous;}
});
test('server starts scoped call, stores its owner and schedules expiry without disclosing API key',async()=>{
  const previous=process.env.OPENAI_API_KEY,original=global.fetch;process.env.OPENAI_API_KEY='test-only';
  try{global.fetch=async(url,options)=>{assert.equal(url,'https://api.openai.com/v1/realtime/calls');assert.equal(options.body.get('sdp'),'v=0');assert.equal(JSON.parse(options.body.get('session')).type,'realtime');assert.equal(JSON.parse(options.body.get('session')).audio.output.voice,'marin');return new Response('answer-sdp',{headers:{location:'/v1/realtime/calls/rtc_test'}});};
    const a=mockRoute();const result=await a.route.POST(req({action:'start',sdp:'v=0'}));assert.equal(result.status,200);assert.deepEqual(result.body,{sdp:'answer-sdp',callId:'rtc_test',seconds:240});assert.equal(a.scheduled.length,1);assert.ok(a.route.maxDuration>v.VOICE_SECONDS+30);assert.deepEqual(a.writes.map(row=>[row.user_id,row.service]),[['user','agenda:voice-session'],['user','agenda:voice-call:rtc_test']]);}finally{global.fetch=original;if(previous===undefined)delete process.env.OPENAI_API_KEY;else process.env.OPENAI_API_KEY=previous;}
});


test('voice returns nonblocking context separately and demands silent tool use',()=>{
 const result=v.voiceResult({answer:'Libre',mode:'ia',warnings:[],slots:[],events:[],informationalEvents:[{title:'Vacances',start:'a',end:'b',allDay:true,description:'secret'}]},'Europe/Paris');
 assert.deepEqual(result.informationalEvents,[{title:'Vacances',start:'a',end:'b',allDay:true,nonBlocking:true}]);
 assert.match(v.voiceSession('mini',v.AGENDA_VOICE).instructions,/appelle-le en silence/);
 assert.match(v.AGENDA_SPEECH_STYLE,/ne bloque jamais un créneau/);
});
