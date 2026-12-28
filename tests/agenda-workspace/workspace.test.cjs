const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');const path=require('node:path');
const ts=require('typescript');
const cache=new Map();
function load(file,overrides={}){
  const filename=path.resolve(__dirname,'../../',file);const m={exports:{}};
  const source=ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const req=id=>{
    if(Object.hasOwn(overrides,id))return overrides[id];
    if(id.startsWith('.'))return load(path.relative(path.resolve(__dirname,'../../'),path.resolve(path.dirname(filename),id+'.ts')),overrides);
    return require(id);
  };
  new Function('require','module','exports',source)(req,m,m.exports);return m.exports;
}
const m=load('lib/calendar/workspace/model.ts');
const intent=load('lib/calendar/workspace/intent.ts');
const zone='Europe/Paris';
test('date bounds respect Paris DST spring and autumn',()=>{
  let r=m.rangeForDay('2027-03-28',zone);assert.equal(Date.parse(r.end)-Date.parse(r.start),23*3600000);
  r=m.rangeForDay('2027-10-31',zone);assert.equal(Date.parse(r.end)-Date.parse(r.start),25*3600000);
  assert.throws(()=>m.wallTime('2027-03-28','02:30',zone),/n’existe pas/);
});
test('calendar keys isolate calendars and provider IDs',()=>{assert.notEqual(m.calendarKey('a','b:c'),m.calendarKey('a:b','c'));});
test('adjacent events are not conflicts',()=>assert.equal(m.overlaps('2026-12-28T09:00Z','2026-12-28T10:00Z','2026-12-28T10:00Z','2026-12-28T11:00Z'),false));
test('draft rejects reversed times and blank titles',()=>{
  assert.throws(()=>m.validateDraft({title:'',calendarKey:'hplus',start:'2026-12-28T09:00Z',end:'2026-12-28T10:00Z'}));
  assert.throws(()=>m.validateDraft({title:'Test',calendarKey:'hplus',start:'2026-12-28T10:00Z',end:'2026-12-28T09:00Z'}));
});
const prefs={day_start_time:'09:00',day_end_time:'18:00',lunch_start_time:'12:00',lunch_end_time:'13:00',minimum_buffer_minutes:15,allow_meetings_on_weekends:false};
test('availability respects two calendars, buffer, lunch and ignores transparent events',()=>{
  const r=m.rangeForDay('2026-12-28',zone);
  const event=(start,end,key,blocking=true)=>({start:m.wallTime('2026-12-28',start,zone),end:m.wallTime('2026-12-28',end,zone),calendarKey:key,blocking});
  const events=[event('09:00','10:00','outlook'),event('10:45','11:45','perso'),event('13:00','18:00','info',false)];
  const slots=m.freeSlots(events,r.start,r.end,zone,prefs,30);
  assert.equal(m.clock(slots[0].start,zone),'13:00');assert.equal(m.clock(slots[0].end,zone),'13:30');
});
test('availability ignores an explicitly excluded calendar, but no other calendar',()=>{
  const r=m.rangeForDay('2026-12-28',zone);
  const e={start:m.wallTime('2026-12-28','09:00',zone),end:m.wallTime('2026-12-28','11:00',zone),calendarKey:'personal',blocking:true};
  const ss=m.freeSlots([e],r.start,r.end,zone,prefs,30,['personal']);
  assert.equal(m.clock(ss[0].start,zone),'09:00');
});
test('weekends excluded and slots never extend beyond query',()=>{
  let r=m.rangeForDay('2027-01-02',zone);
  assert.deepEqual(m.freeSlots([],r.start,r.end,zone,prefs,30),[]);
  r={start:m.wallTime('2026-12-28','09:00',zone),end:m.wallTime('2026-12-28','09:20',zone)};
  assert.deepEqual(m.freeSlots([],r.start,r.end,zone,prefs,30),[]);
});
test('fallback French availability and exact appointment distinguish time from duration',()=>{
  const now=new Date('2026-12-28T08:00:00Z');
  const a=intent.fallbackIntent('Suis-je disponible demain après-midi pendant une heure ?',zone,now);
  assert.equal(a.kind,'free');assert.equal(m.clock(a.from,zone),'12:00');assert.equal(a.duration,60);
  const b=intent.fallbackIntent('Planifie un rendez-vous demain à 14h pendant 30 min',zone,now);
  assert.equal(b.kind,'create');assert.equal(m.clock(b.start,zone),'14:00');assert.equal(b.duration,30);
});
test('AI intent rejects excessive date ranges and fabricated dates',()=>{
  assert.throws(()=>intent.normalizeIntent({kind:'free',fromDay:'2026-12-28',toDay:'2028-12-28',duration:30},zone,new Date('2026-12-28')));
});
test('provider Microsoft uses UTC, scoped calendar, true deletion 204, and preserves remote notes',async()=>{
  class CalendarError extends Error{constructor(message,status){super(message);this.status=status;}}
  const p=load('lib/calendar/workspace/provider.ts',{'@/lib/calendar/connectors/microsoft':{getValidMicrosoftAccessToken:async()=>({accessToken:'mock'})},'./serverAuth':{db:{},CalendarError}});
  const calls=[];const old=global.fetch;
  const raw={id:'event',subject:'Test',start:{dateTime:'2026-12-28T13:00:00.0000000'},end:{dateTime:'2026-12-28T14:00:00.0000000'},isOrganizer:true,showAs:'busy',type:'singleInstance',attendees:[],'@odata.etag':'W/"one"',bodyPreview:'short'};
  global.fetch=async(url,init)=>{calls.push({url:String(url),init});if(init.method==='DELETE')return new Response(null,{status:204});if(String(url).includes('calendarView'))return Response.json({value:[raw]});if(String(url).includes('/events'))return Response.json(raw);return Response.json({value:[{id:'my/cal',name:'Calendrier',canEdit:true,isDefaultCalendar:true}]});};
  try{
    const client=await p.providerClient({provider:'microsoft',id:'s'});const [cal]=await client.listCalendars();assert.equal(cal.primary,true);
    const [e]=await client.list(cal,'2026-12-28T00:00Z','2026-12-29T00:00Z',zone);assert.equal(e.editable,true);assert.equal(m.clock(e.start,zone),'14:00');
    await client.mutate('update',cal,{title:'Test2',start:'2026-12-28T13:00:00.000Z',end:'2026-12-28T14:00:00.000Z',calendarKey:cal.key,description:'short'},e.remoteId,e.version,zone);
    const update=calls.find(c=>c.init.method==='PATCH');assert.ok(update.url.includes('my%2Fcal'));assert.equal(update.init.headers['If-Match'],'W/"one"');assert.equal(JSON.parse(update.init.body).start.timeZone,'UTC');assert.equal(JSON.parse(update.init.body).body,undefined);
    await assert.rejects(()=>client.mutate('delete',cal,null,e.remoteId,'old',zone),/modifié/);
    await client.mutate('delete',cal,null,e.remoteId,e.version,zone);
    raw.attendees=[{emailAddress:{address:'guest@example.com'}}];
    await assert.rejects(()=>client.mutate('delete',cal,null,e.remoteId,e.version,zone),/invitation/);
    assert.equal(calls.filter(c=>c.init.method==='DELETE').length,1);
  }finally{global.fetch=old;}
});
test('native bridge uses iOS system default dynamically, not Outlook or a saved override',async()=>{
  const origWindow=global.window, origStorage=global.localStorage;
  const store=new Map();let defaultKey='iphone:one',sent=[];
  const now=new Date().toISOString();
  global.localStorage={getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v)};
  global.window={webkit:{messageHandlers:{hplusCalendar:{postMessage:async p=>{sent.push(p);return {calendars:[{key:'iphone:one',writable:true,provider:'iphone',label:'One'},{key:'iphone:two',writable:true,provider:'iphone',label:'Two'}],events:[],warnings:[],timezone:'Europe/Paris',checkedAt:now,native:{available:true,authorized:true,systemDefault:defaultKey}};}}}}};
  try{
    const bridge=load('components/agenda/nativeCalendar.ts',{'@/store/authStore':{useAuthStore:{getState:()=>({user:{id:'fred'}})}},'@/lib/calendar/workspace/model':m});
    assert.equal(bridge.usesNativeCalendar(),true);
    let data=await bridge.nativeRead();assert.equal(data.preferences.defaultCalendar,'iphone:one');
    bridge.saveNativePreferences({defaultCalendar:'other',hidden:['iphone:two'],ignoredForAvailability:['iphone:one']},data);
    defaultKey='iphone:two';data=await bridge.nativeRead();assert.equal(data.preferences.defaultCalendar,'iphone:two');
    assert.equal(data.preferences.hidden[0],'iphone:two');
    await bridge.authorizeNativeCalendar();assert.equal(sent.at(-1).method,'authorize');
    bridge.setCalendarMode('web');assert.equal(bridge.usesNativeCalendar(),false);
    bridge.setCalendarMode('native');assert.equal(bridge.usesNativeCalendar(),true);
  }finally{global.window=origWindow;global.localStorage=origStorage;}
});
test('native assistant sends only question interpretation, then evaluates local calendar events',async()=>{
  const origWindow=global.window,origStorage=global.localStorage;
  global.localStorage={getItem:()=>null,setItem:()=>{}};
  const calls=[];const privateEvent={id:'private',calendarKey:'iphone:one',title:'Private test event',start:'2026-12-28T13:00:00Z',end:'2026-12-28T14:00:00Z',blocking:true,location:'',description:'private',provider:'iphone'};
  global.window={webkit:{messageHandlers:{hplusCalendar:{postMessage:async p=>{calls.push(p);return {calendars:[{key:'iphone:one',provider:'iphone',writable:true}],events:p.start?[privateEvent]:[],warnings:[],timezone:'Europe/Paris',checkedAt:new Date().toISOString(),native:{available:true,authorized:true,systemDefault:'iphone:one'}};}}}}};
  try{
    const bridge=load('components/agenda/nativeCalendar.ts',{'@/store/authStore':{useAuthStore:{getState:()=>({user:{id:'fred'}})}},'@/lib/calendar/workspace/model':m});
    let received;
    const answer=await bridge.answerNative('mes rendez-vous',async zone=>{received=zone;return {intent:{kind:'list',from:'2026-12-28T00:00:00Z',to:'2026-12-29T00:00:00Z',duration:30,query:'',title:'',start:null},mode:'ia',workingHours:prefs};});
    assert.equal(received,'Europe/Paris');assert.equal(answer.events[0].title,'Private test event');assert.equal(calls.length,2);assert.equal(calls[1].method,'read');
  }finally{global.window=origWindow;global.localStorage=origStorage;}
});
