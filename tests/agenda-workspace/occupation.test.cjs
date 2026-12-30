const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');const path=require('node:path');const ts=require('typescript');
function load(file){
  const filename=path.resolve(__dirname,'../../',file),m={exports:{}};
  const source=ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const req=id=>id.startsWith('.')?load(path.relative(path.resolve(__dirname,'../../'),path.resolve(path.dirname(filename),id+'.ts'))):require(id);
  new Function('require','module','exports',source)(req,m,m.exports);return m.exports;
}
const {wallTime,freeSlots}=load('lib/calendar/workspace/model.ts');
const {occupationForDay,occupationForPeriod,isExtendedEvent}=load('lib/calendar/workspace/occupation.ts');
const day='2026-12-29',zone='Europe/Paris';
const prefs={day_start_time:'09:00',day_end_time:'18:00',lunch_start_time:'12:00',lunch_end_time:'13:00',minimum_buffer_minutes:15,allow_meetings_on_weekends:false};
const e=(a,b,key='cal',blocking=true,d=day)=>({start:wallTime(d,a,zone),end:wallTime(d,b,zone),calendarKey:key,blocking});
test('overlaps count once, lunch excluded, out of hours clipped',()=>{
  const events=[e('08:00','10:00'),e('09:30','11:30'),e('11:00','14:00'),e('17:30','19:00')];
  assert.deepEqual(occupationForDay(day,zone,prefs,events,[]),{workingMinutes:480,bookedMinutes:270,unbookedMinutes:210});
});
test('informational and ignored events do not count, hidden blocking calendars do',()=>{
  const events=[e('09:00','10:00','hidden'),e('10:00','11:00','ignored'),e('13:00','14:00','info',false)];
  assert.deepEqual(occupationForDay(day,zone,prefs,events,['ignored']),{workingMinutes:480,bookedMinutes:60,unbookedMinutes:420});
});
test('protected time excluded even if occupied; weekends zero',()=>{
  const p={...prefs,protected_time_blocks:[{startTime:'10:00',endTime:'11:00'},{startTime:'10:30',endTime:'11:30'}]};
  assert.deepEqual(occupationForDay(day,zone,p,[e('09:00','12:00')],[]),{workingMinutes:390,bookedMinutes:90,unbookedMinutes:300});
  assert.deepEqual(occupationForDay('2027-01-02',zone,p,[],[]),{workingMinutes:0,bookedMinutes:0,unbookedMinutes:0});
});
test('all-day, legacy full-day and multi-day events excluded from occupation and slot proposals',()=>{
  const events=[e('00:00','23:59'),{...e('09:00','10:00'),allDay:true},{...e('10:00','11:00'),end:wallTime('2026-12-31','11:00',zone)},e('14:00','15:00')];
  assert.deepEqual(occupationForPeriod([day,'2026-12-30'],zone,prefs,events,[]),{workingMinutes:960,bookedMinutes:60,unbookedMinutes:900});
  const slots=freeSlots(events,wallTime(day,'09:00',zone),wallTime(day,'18:00',zone),zone,prefs,30);
  assert.equal(slots[0].start,wallTime(day,'09:00',zone));
  assert.ok(slots.every(s=>s.end<=wallTime(day,'13:45',zone)||s.start>=wallTime(day,'15:15',zone)));
});
test('short overnight events still count during working hours',()=>{
  const overnight={...e('17:00','18:00'),end:wallTime('2026-12-30','10:00',zone)};
  assert.equal(isExtendedEvent(overnight,zone),false);
  assert.equal(occupationForPeriod([day,'2026-12-30'],zone,prefs,[overnight],[]).bookedMinutes,120);
});
test('civil all-day event on DST transition is excluded even when shorter than 24h',()=>{
  const event={start:wallTime('2027-03-28','00:00',zone),end:wallTime('2027-03-29','00:00',zone),allDay:false};
  assert.equal(Date.parse(event.end)-Date.parse(event.start),23*3600000);
  assert.equal(isExtendedEvent(event,zone),true);
});
test('invalid working time never generates a fabricated zero',()=>assert.equal(occupationForDay(day,zone,{...prefs,day_start_time:'18:00'},[],[]),null));
test('visual occupation defaults to every calendar and follows multi-select without booking preferences',()=>{
  const {displayedOccupation,eventsForSelection}=load('lib/calendar/workspace/occupation.ts');
  const events=[e('09:00','10:00','work'),e('10:00','11:00','family'),e('09:30','10:30','icloud'),{...e('00:00','23:59','family'),allDay:true}];
  assert.equal(displayedOccupation(day,zone,prefs,events,null).bookedMinutes,120);
  assert.equal(displayedOccupation(day,zone,prefs,events,['family','icloud']).bookedMinutes,90);
  assert.equal(displayedOccupation(day,zone,prefs,events,['work']).bookedMinutes,60);
  assert.equal(displayedOccupation(day,zone,prefs,events,[]).bookedMinutes,0);
  assert.equal(eventsForSelection(events,['family']).length,2);
});
test('agenda initial filter honors saved visibility, manual overrides never mutate settings',()=>{
  const {agendaFilterKeys}=load('lib/calendar/workspace/occupation.ts');
  const keys=['work','family','legacy','hplus'],hidden=['legacy','hplus'];
  assert.deepEqual(agendaFilterKeys(keys,hidden),['work','family']);
  assert.deepEqual(agendaFilterKeys(keys,hidden,null),keys);
  assert.deepEqual(agendaFilterKeys(keys,hidden,['legacy','missing']),['legacy']);
  assert.deepEqual(agendaFilterKeys(keys,hidden,[]),[]);
  assert.deepEqual(agendaFilterKeys([...keys,'new'],hidden),['work','family','new']);
  assert.deepEqual(agendaFilterKeys(keys,hidden),['work','family']);
  assert.deepEqual(hidden,['legacy','hplus']);
});

test('day rates are not reported as zero if a displayed iPhone calendar is outside its verified window',()=>{
  const {iphoneDayCovered}=load('lib/calendar/workspace/occupation.ts');
  const coverage=[{key:'a',from:wallTime('2026-12-30','00:00',zone),to:wallTime('2027-01-30','00:00',zone)},{key:'b',from:null,to:null}];
  assert.equal(iphoneDayCovered('2026-12-29',zone,coverage,['a']),false);
  assert.equal(iphoneDayCovered('2026-12-30',zone,coverage,['a']),true);
  assert.equal(iphoneDayCovered('2027-01-30',zone,coverage,['a']),false);
  assert.equal(iphoneDayCovered('2026-12-30',zone,coverage,['a','b']),false);
  assert.equal(iphoneDayCovered('2026-12-29',zone,coverage,['hplus']),true);
});


test('same availability policy ignores full-day and long blocks but keeps hourly conflicts and buffers',()=>{
 const {blocksAvailability}=load('lib/calendar/workspace/model.ts');
 const long={...e('09:00','10:00'),end:wallTime('2027-01-03','10:00',zone)};
 const full=e('00:00','23:59'),timed=e('10:00','11:00');
 assert.equal(blocksAvailability(long,zone),false);assert.equal(blocksAvailability(full,zone),false);
 assert.equal(blocksAvailability(timed,zone),true);assert.equal(blocksAvailability(timed,zone,['cal']),false);
 const slots=freeSlots([long,full,timed],wallTime(day,'09:00',zone),wallTime(day,'12:00',zone),zone,prefs,30);
 assert.deepEqual(slots.map(s=>s.start),[wallTime(day,'09:00',zone),wallTime(day,'11:15',zone)]);
});
