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

const mockError={CalendarError:class extends Error{constructor(message,status=400){super(message);this.status=status;}}};
const credentials=load('lib/calendar/workspace/icloudCredentials.ts');
const appleDav=load('lib/calendar/workspace/icloudDav.ts',{'./serverAuth':mockError});
const apple=load('lib/calendar/workspace/icloud.ts',{'./serverAuth':mockError,'ical.js':{default:require('ical.js')}});
test('iCloud credentials encrypted, authenticated and isolated by user',()=>{
  const old=process.env.CALENDAR_CREDENTIAL_KEY;process.env.CALENDAR_CREDENTIAL_KEY='test-only-credential-key-32-chars-minimum';
  try{const c={email:'test@example.com',password:'abcd-efgh-ijkl-mnop'};const secret=credentials.sealCredentials('a',c);assert.ok(!secret.includes(c.password)&&!secret.includes(c.email));assert.deepEqual(credentials.openCredentials('a',secret),c);assert.throws(()=>credentials.openCredentials('b',secret));assert.notEqual(credentials.sealCredentials('a',c),secret);}finally{if(old===undefined)delete process.env.CALENDAR_CREDENTIAL_KEY;else process.env.CALENDAR_CREDENTIAL_KEY=old;}
});
test('CalDAV URL rejects non-Apple origins and out-of-calendar event IDs',()=>{
  assert.equal(appleDav.safeDavURL('https://p12-caldav.icloud.com/123/calendar/').hostname,'p12-caldav.icloud.com');
  for(const s of ['http://caldav.icloud.com/','https://caldav.icloud.com.evil.example/','https://evil.example/','https://test@caldav.icloud.com/','https://caldav.icloud.com:8443/'])assert.throws(()=>appleDav.safeDavURL(s));
  const c='https://p12-caldav.icloud.com/123/calendar/';
  assert.throws(()=>appleDav.eventURL('../unrelated/e.ics',c));
  assert.throws(()=>appleDav.eventURL('folder%2fe.ics',c));
  assert.equal(appleDav.eventURL('test.ics',c),c+'test.ics');
});
test('CalDAV discovery includes private shared calendar and permission restrictions',async()=>{
  const previous=global.fetch,seen=[];
  const wrap=inner=>'<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:a="http://apple.com/ns/ical/">'+inner+'</d:multistatus>';
  const prop=(href,content)=>'<d:response><d:href>'+href+'</d:href><d:propstat><d:prop>'+content+'</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>';
  const calendar=(name,permission)=>'<d:resourcetype><d:collection/><c:calendar/></d:resourcetype><d:displayname>'+name+'</d:displayname><d:current-user-privilege-set><d:privilege><d:'+permission+'/></d:privilege></d:current-user-privilege-set><c:supported-calendar-component-set><c:comp name="VEVENT"/></c:supported-calendar-component-set><a:calendar-color>#E8AC18FF</a:calendar-color>';
  try{
    global.fetch=async(url,init)=>{seen.push({url:String(url),method:init.method,headers:init.headers}); if(seen.length===1)return new Response(wrap(prop('/','<d:current-user-principal><d:href>https://p12-caldav.icloud.com/123/principal/</d:href></d:current-user-principal>')),{status:207});if(seen.length===2)return new Response(wrap(prop('/123/principal/','<c:calendar-home-set><d:href>/123/calendars/</d:href></c:calendar-home-set>')),{status:207});return new Response(wrap(prop('/123/calendars/family/',calendar('Famille','write'))+prop('/123/calendars/info/',calendar('Info','read'))),{status:207});};
    const c=await appleDav.dav({email:'test@example.com',password:'abcd-efgh-ijkl-mnop'}).discover();
    assert.deepEqual(c.map(x=>[x.label,x.writable]),[['Famille',true],['Info',false]]);assert.ok(seen.every(x=>x.method==='PROPFIND'&&x.headers.Authorization.startsWith('Basic ')));
  }finally{global.fetch=previous;}
});
test('CalDAV rejects foreign redirect without sending credentials',async()=>{
  const previous=global.fetch;let calls=0;
  try{global.fetch=async()=>{calls++;return new Response(null,{status:302,headers:{location:'https://evil.example'}});};await assert.rejects(appleDav.dav({email:'a@b.co',password:'abcd-efgh-ijkl-mnop'}).discover());assert.equal(calls,1);}finally{global.fetch=previous;}
});
const cal={key:'family',calendarId:'https://p12-caldav.icloud.com/123/calendar/',sourceId:'a',provider:'icloud',label:'Famille',writable:true,primary:false};
const wrapIcs=lines=>['BEGIN:VCALENDAR','VERSION:2.0','BEGIN:VEVENT','UID:test','SUMMARY:Test famille',...lines,'END:VEVENT','END:VCALENDAR',''].join('\r\n');
test('iCloud event times, all-day dates, transparency and read-only invitations',()=>{
  const e=apple.mapResource(wrapIcs(['DTSTART:20261228T090000Z','DTEND:20261228T100000Z']),cal.calendarId+'test.ics','"1"',cal,zone)[0];
  assert.equal(e.start,'2026-12-28T09:00:00.000Z');assert.equal(e.editable,true);
  const a=apple.mapResource(wrapIcs(['DTSTART;VALUE=DATE:20261228','DTEND;VALUE=DATE:20261229','TRANSP:TRANSPARENT']),cal.calendarId+'test.ics','"2"',cal,zone)[0];
  assert.equal(a.start,'2026-12-27T23:00:00.000Z');assert.equal(a.blocking,false);assert.equal(a.editable,false);
  const i=apple.mapResource(wrapIcs(['DTSTART:20261228T090000Z','DTEND:20261228T100000Z','ATTENDEE:mailto:example@example.com']),cal.calendarId+'test.ics','"1"',cal,zone)[0];assert.equal(i.editable,false);
  assert.throws(()=>apple.mapResource(wrapIcs(['DTSTART:20261228T090000Z','DTEND:20261228T100000Z','RRULE:FREQ=DAILY']),cal.calendarId+'test.ics','"1"',cal,zone));
});
test('pastel colors preserve individual source accents; holidays are informational',()=>{
  assert.notEqual(m.pastelAccent('#CC3333','microsoft'),m.pastelAccent('#22BB55','microsoft'));
  assert.equal(m.informationalCalendar('Jours fériés - France'),true);assert.equal(m.informationalCalendar('Famille'),false);
});
test('iCloud unexpanded recurring data produces concrete read-only occurrences within range',()=>{
  const data=wrapIcs(['DTSTART:20261228T090000Z','DTEND:20261228T100000Z','RRULE:FREQ=DAILY;COUNT=4','EXDATE:20261229T090000Z']);
  const e=apple.mapResource(data,cal.calendarId+'test.ics','"3"',cal,zone,'2026-12-28T00:00:00Z','2026-12-31T00:00:00Z');
  assert.deepEqual(e.map(x=>x.start),['2026-12-28T09:00:00.000Z','2026-12-30T09:00:00.000Z']);assert.ok(e.every(x=>!x.editable));
});


test('month ribbons span adjacent dates, respect exclusive midnight and count overflow',()=>{
 const {weekLayout}=load('lib/calendar/workspace/monthLayout.ts');
 const days=Array.from({length:7},(_,i)=>m.addDay('2027-01-04',i));
 const e=(id,start,end,allDay=false)=>({id,start,end,allDay,calendarKey:'cal',title:id});
 const at=(d,t)=>m.wallTime(d,t,zone);
 const events=[e('trip',at('2027-01-03','00:00'),at('2027-01-06','00:00'),true),
   e('one',at('2027-01-05','09:00'),at('2027-01-05','10:00')),
   e('two',at('2027-01-05','10:00'),at('2027-01-05','11:00')),
   e('three',at('2027-01-05','11:00'),at('2027-01-05','12:00')),
   e('next',at('2027-01-10','00:00'),at('2027-01-12','00:00'),true)];
 const layout=weekLayout(days,events,zone);
 const trip=layout.visible.find(s=>s.event.id==='trip');
 assert.deepEqual([trip.from,trip.to,trip.continuesBefore,trip.continuesAfter],[0,1,true,false]);
 assert.equal(layout.overflow[1],1);assert.equal(layout.totals[2],0);
 assert.equal(layout.visible.find(s=>s.event.id==='next').continuesAfter,true);
 assert.equal(layout.visible.filter(s=>s.event.id!=='trip'&&s.from===1).length,2);
});
test('assistant uses nonblocking long events for context, not conflicts',async()=>{
 const day='2090-01-03',r=m.rangeForDay(day,zone),start=m.wallTime(day,'10:00',zone),end=m.wallTime(day,'11:00',zone);
 const long={id:'long',title:'Congés',start:r.start,end:r.end,allDay:true,blocking:true,calendarKey:'cal'};
 const timed={id:'timed',title:'Réunion',start:m.wallTime(day,'14:00',zone),end:m.wallTime(day,'15:00',zone),allDay:false,blocking:true,calendarKey:'cal'};
 let kind='free',warnings=[];
 const route=load('app/api/calendar/workspace/ask/route.ts', {
  'next/server':{},'@/lib/ai/client':{logAiUsage:async()=>{}},'@/lib/ai/usagePricing':{priceOpenAiUsage:()=>0},
  '@/lib/calendar/workspace/serverAuth':{json:(body,status=200)=>({body,status}),userFor:async()=> 'test'},
  '@/lib/calendar/workspace/service':{workspace:async()=>({events:[long,timed],calendars:[{provider:'icloud'}],preferences:{ignoredForAvailability:[]},warnings})},
  '@/lib/calendar/availability':{getSchedulingPreferences:async()=>({...prefs,timezone:zone,allow_meetings_on_weekends:true})},
  '@/lib/calendar/workspace/model':m,'@/lib/calendar/workspace/intent':{fallbackIntent:()=>({kind,from:start,to:end,duration:30,start,title:'Test'})}
 });
 const prior=process.env.OPENAI_API_KEY;delete process.env.OPENAI_API_KEY;
 try {
  const request={json:async()=>({prompt:'Libre ?'})};
  let result=(await route.POST(request)).body;assert.equal(result.slots.length,2);assert.equal(result.informationalEvents[0].id,'long');assert.deepEqual(result.events,[]);
  kind='create';result=(await route.POST(request)).body;assert.equal(result.slots.length,1);assert.deepEqual(result.events,[]);assert.equal(result.informationalEvents[0].id,'long');
  kind='free';warnings=['agenda non vérifié'];result=(await route.POST(request)).body;assert.deepEqual(result.slots,[]);
 }finally{if(prior!==undefined)process.env.OPENAI_API_KEY=prior;}
});

test('explicit calendar links never guess from labels and keep the iPhone snapshot on read failure',()=>{
 const snapshot={key:'iphone-v2:abc:family',provider:'iphone',label:'Famille',writable:false};
 const live={key:'direct-family',provider:'icloud',label:'Famille',writable:true};
 const other={key:'another-account',provider:'icloud',label:'Famille',writable:true};
 const all=[snapshot,live,other],links={[snapshot.key]:live.key};
 assert.deepEqual(m.suppressedIphoneKeys(all,{},new Set([live.key])),[]);
 assert.deepEqual(m.suppressedIphoneKeys(all,links,new Set([other.key])),[]);
 assert.deepEqual(m.suppressedIphoneKeys(all,links,new Set([live.key])),[snapshot.key]);
 assert.deepEqual(m.normalizePrefs({linkedIphoneCalendars:links}).linkedIphoneCalendars,links);
});
test('iCloud writes one stable resource per request, checks saved event, modifies and removes that resource',async()=>{
 const savedEnv=process.env.CALENDAR_CREDENTIAL_KEY;process.env.CALENDAR_CREDENTIAL_KEY='test-calendar-key-32-chars-minimum';
 const draft={calendarKey:cal.key,title:'Test de synchronisation',start:'2027-01-03T10:00:00.000Z',end:'2027-01-03T11:00:00.000Z',description:'Note',location:'Maison',requestId:'4ac73365-a95a-4328-9dd4-6a2251bf6d30'};
 const source={user_id:'test',access_token:credentials.sealCredentials('test',{email:'test@example.com',password:'abcd-efgh-ijkl-mnop'})};
 let resource=null,etag='"one"',writes=0,removes=0;
 const prior=global.fetch;
 try{
  global.fetch=async(url,init)=>{
   assert.equal(String(url),cal.calendarId+draft.requestId+'.ics');
   if(init.method==='GET')return resource?new Response(resource,{headers:{etag}}):new Response(null,{status:404});
   if(init.method==='PUT'){
    if(init.headers['If-None-Match']==='*'&&resource)return new Response(null,{status:412});
    if(init.headers['If-Match']&&init.headers['If-Match']!==etag)return new Response(null,{status:412});
    resource=init.body;writes++;etag='"'+writes+'"';return new Response(null,{status:201});
   }
   if(init.method==='DELETE'){assert.equal(init.headers['If-Match'],etag);resource=null;removes++;return new Response(null,{status:204});}
   throw Error('unexpected request');
  };
  const client=apple.icloudClient(source);
  const a=await client.mutate('create',cal,draft,null,null,zone);
  const b=await client.mutate('create',cal,draft,null,null,zone);
  assert.equal(writes,1);assert.equal(a.id,b.id);assert.equal(a.version,etag);
  await assert.rejects(()=>client.mutate('create',cal,{...draft,title:'Different'},null,null,zone),/existe déjà/);
  const c=await client.mutate('update',cal,{...draft,title:'Modifié',description:'Note modifiée'},a.remoteId,a.version,zone);
  assert.equal(c.title,'Modifié');assert.equal(c.description,'Note modifiée');
  await assert.rejects(()=>client.mutate('delete',cal,null,a.remoteId,a.version,zone),/changé/);
  assert.equal(await client.mutate('delete',cal,null,c.remoteId,c.version,zone),null);
  assert.equal(removes,1);assert.equal(resource,null);
 }finally{global.fetch=prior;if(savedEnv===undefined)delete process.env.CALENDAR_CREDENTIAL_KEY;else process.env.CALENDAR_CREDENTIAL_KEY=savedEnv;}
});
test('Google retries use the same event id instead of inserting a duplicate',async()=>{
 const p=load('lib/calendar/workspace/provider.ts',{'@/lib/calendar/connectors/microsoft':{},'./serverAuth':mockError});
 const draft={title:'Test',start:'2027-01-03T10:00:00.000Z',end:'2027-01-03T11:00:00.000Z',calendarKey:'g',requestId:'4ac73365-a95a-4328-9dd4-6a2251bf6d30'};
 const eventId=draft.requestId.replace(/-/g,'');
 const cal={key:'g',calendarId:'gcal',sourceId:'s',provider:'google',writable:true};
 const event={id:eventId,summary:draft.title,start:{dateTime:draft.start},end:{dateTime:draft.end},organizer:{self:true},etag:'"a"'};
 const prior=global.fetch;let created=false,inserted=0;
 try{
  global.fetch=async(url,init)=>{
   if(init.method==='POST'){assert.equal(JSON.parse(init.body).id,eventId);if(created)return new Response(null,{status:409});created=true;inserted++;return Response.json(event);}
   assert.ok(String(url).endsWith('/events/'+eventId));return Response.json(event);
  };
  const client=await p.providerClient({provider:'google',access_token:'test',token_expires_at:new Date(Date.now()+3600000).toISOString()});
  const first=await client.mutate('create',cal,draft,null,null,zone), second=await client.mutate('create',cal,draft,null,null,zone);
  assert.equal(first.id,second.id);assert.equal(inserted,1);
 }finally{global.fetch=prior;}
});
test('identical appointment only deduplicated inside the actual destination calendar',()=>{
 const draft={calendarKey:'family',title:'Dentiste',start:'2027-01-03T10:00:00Z',end:'2027-01-03T11:00:00Z',location:'',description:''};
 const e={...draft,id:'external',allDay:false};
 assert.equal(m.exactDuplicate([{...e,calendarKey:'work'}],draft),undefined);
 assert.equal(m.exactDuplicate([{...e,title:'Autre'}],draft),undefined);
 assert.equal(m.exactDuplicate([e],draft).id,'external');
});
