const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');const path=require('node:path');const ts=require('typescript');
function load(file){
  const filename=path.resolve(__dirname,'../../',file),m={exports:{}};
  const source=ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const req=id=>id.startsWith('.')?load(path.relative(path.resolve(__dirname,'../../'),path.resolve(path.dirname(filename),id+'.ts'))):require(id);
  new Function('require','module','exports',source)(req,m,m.exports);return m.exports;
}
const {wallTime}=load('lib/calendar/workspace/model.ts');
const {occupationForDay,occupationForPeriod}=load('lib/calendar/workspace/occupation.ts');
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
test('all-day busy and period aggregation',()=>{
  const events=[e('00:00','23:59')];assert.deepEqual(occupationForPeriod([day,'2026-12-30'],zone,prefs,events,[]),{workingMinutes:960,bookedMinutes:480,unbookedMinutes:480});
});
test('invalid working time never generates a fabricated zero',()=>assert.equal(occupationForDay(day,zone,{...prefs,day_start_time:'18:00'},[],[]),null));
