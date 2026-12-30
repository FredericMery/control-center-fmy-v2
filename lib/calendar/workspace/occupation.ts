import { clock, localDay, wallTime, rangeForDay, type IphoneCoverage, type WorkingHours, type WorkspaceEvent } from './model';

type Span = [number, number];
export type Occupation = { workingMinutes: number; bookedMinutes: number; unbookedMinutes: number };

function union(spans: Span[]): Span[] {
  const valid = spans.filter(([a,b]) => Number.isFinite(a) && Number.isFinite(b) && a < b).sort((a,b)=>a[0]-b[0]);
  const merged: Span[] = [];
  for (const [a,b] of valid) {
    const last = merged[merged.length-1];
    if (last && last[1] >= a) last[1] = Math.max(last[1],b);
    else merged.push([a,b]);
  }
  return merged;
}
function intersect(a: Span,b: Span): Span {return [Math.max(a[0],b[0]),Math.min(a[1],b[1])];}
function milliseconds(spans: Span[]) {return union(spans).reduce((sum,[a,b])=>sum+b-a,0);}
function subtract(source: Span, blocks: Span[]): Span[] {
  let cursor=source[0]; const result: Span[]=[];
  for(const [a,b] of union(blocks.map(s=>intersect(source,s)))) {
    if(a>cursor) result.push([cursor,a]);
    cursor=Math.max(cursor,b);
  }
  if(cursor<source[1]) result.push([cursor,source[1]]);
  return result;
}
// Some iPhone snapshots encode all-day events as ordinary timed events.
export function isExtendedEvent(event: Pick<WorkspaceEvent,'allDay'|'start'|'end'>,zone:string):boolean {
  if(event.allDay)return true;
  const start=Date.parse(event.start),end=Date.parse(event.end);
  if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start)return false;
  if(end-start>=86400000)return true;
  // Also recognize civil days (including 23-hour DST days and 23:59 endings).
  return clock(event.start,zone)==='00:00' &&
    ((clock(event.end,zone)==='00:00'&&localDay(event.start,zone)!==localDay(event.end,zone))||
      (clock(event.end,zone)==='23:59'&&localDay(event.start,zone)===localDay(event.end,zone)));
}
// Actual reserved time, not bookable time: no buffer is added. Invisible calendars
// still count unless explicitly excluded from availability.
export function occupationForDay(day:string, zone:string, prefs:WorkingHours, events:WorkspaceEvent[], ignored:string[]):Occupation|null {
  try {
    const empty={workingMinutes:0,bookedMinutes:0,unbookedMinutes:0};
    const weekday=new Date(day+'T12:00Z').getUTCDay();
    if(!prefs.allow_meetings_on_weekends && [0,6].includes(weekday))return empty;
    const span=(a:string,b:string):Span=>[Date.parse(wallTime(day,a.slice(0,5),zone)),Date.parse(wallTime(day,b.slice(0,5),zone))];
    const work=span(prefs.day_start_time,prefs.day_end_time);
    if(work[1]<=work[0])return null;
    const pauses:Span[]=[];
    const pause=(a:unknown,b:unknown)=>{if(typeof a==='string' && typeof b==='string')pauses.push(span(a,b));};
    pause(prefs.lunch_start_time,prefs.lunch_end_time);
    for(const block of prefs.protected_time_blocks||[])pause(block.startTime,block.endTime);
    const windows=subtract(work,pauses);
    const busy=events.filter(e=>e.blocking&&!ignored.includes(e.calendarKey)&&Date.parse(e.start)<work[1]&&Date.parse(e.end)>work[0]&&!isExtendedEvent(e,zone)).map(e=>[Date.parse(e.start),Date.parse(e.end)] as Span);
    const workingMinutes=milliseconds(windows)/60000;
    const bookedMinutes=milliseconds(windows.flatMap(w=>busy.map(b=>intersect(w,b))))/60000;
    return {workingMinutes,bookedMinutes,unbookedMinutes:Math.max(0,workingMinutes-bookedMinutes)};
  }catch{return null;}
}
export function occupationForPeriod(days:string[],zone:string,prefs:WorkingHours,events:WorkspaceEvent[],ignored:string[]):Occupation|null {
  const result={workingMinutes:0,bookedMinutes:0,unbookedMinutes:0};
  for(const d of days) {
    const value=occupationForDay(d,zone,prefs,events,ignored);
    if(!value)return null;
    result.workingMinutes+=value.workingMinutes;
    result.bookedMinutes+=value.bookedMinutes;
    result.unbookedMinutes+=value.unbookedMinutes;
  }
  return result;
}

// The visual occupancy follows the selected calendars, not the booking rules.
// null means every synchronized calendar (including calendars hidden in old preferences).
export function eventsForSelection(events:WorkspaceEvent[], selected:readonly string[]|null):WorkspaceEvent[] {
  return selected===null?events:events.filter(e=>selected.includes(e.calendarKey));
}
export function displayedOccupation(day:string,zone:string,prefs:WorkingHours,events:WorkspaceEvent[],selected:readonly string[]|null):Occupation|null {
  return occupationForDay(day,zone,prefs,eventsForSelection(events,selected),[]);
}

// undefined = saved visibility settings, null = explicitly show all connected agenda sources.
// A session override is separate from the persisted preferences and never changes synchronization.
export function agendaFilterKeys(keys:readonly string[],hidden:readonly string[],override?:readonly string[]|null):string[]{
  const unique=[...new Set(keys)];
  if(override===undefined)return unique.filter(k=>!hidden.includes(k));
  return override===null?unique:unique.filter(k=>override.includes(k));
}
export function occupationAccent(percent:number|null):string{
  return percent===null?'#7893ad':percent>=70?'#f1a0a9':percent>=40?'#f2cd84':percent>0?'#84dfcd':'#88a4b7';
}

// A missing window is unknown, never 0% booked. Only the displayed calendars
// need coverage for the visual rate; availability rules remain server-side.
export function iphoneDayCovered(day:string,zone:string,coverage:readonly IphoneCoverage[]|undefined,selected:readonly string[]|null):boolean {
  const range=rangeForDay(day,zone);
  return (coverage||[]).filter(c=>selected===null||selected.includes(c.key)).every(c=>!!c.from&&!!c.to&&c.from<=range.start&&c.to>=range.end);
}
