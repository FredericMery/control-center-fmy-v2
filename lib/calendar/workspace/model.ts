import {schoolZone,type SchoolZone} from './schoolHolidays';
export type CalendarChoice = {
  key: string; sourceId: string | null; calendarId: string | null;
  provider: string; label: string; writable: boolean; primary: boolean; color?: string;
};
export type WorkspaceEvent = {
  id: string; calendarKey: string; remoteId: string | null; version: string | null;
  title: string; start: string; end: string; allDay: boolean; blocking: boolean;
  location: string; description: string; editable: boolean; provider: string;
};
export type WorkspacePreferences = { defaultCalendar: string; hidden: string[]; ignoredForAvailability: string[]; schoolZone?:SchoolZone; linkedIphoneCalendars?: Record<string,string> };
export type IphoneCoverage = {key:string;from:string|null;to:string|null};
export type WorkspaceData = {
  calendars: CalendarChoice[]; events: WorkspaceEvent[]; warnings: string[]; occupationWarnings?: string[]; iphoneCoverage?: IphoneCoverage[]; iphoneCoverageWarnings?: string[]; iphoneSyncSeverity?: 'ok'|'stale'|'warning'|'error';
  preferences: WorkspacePreferences; suppressedIphoneKeys?: string[]; preferencesConfigured?:boolean; timezone: string; checkedAt: string; accounts?: string[]; iphoneSync?: {lastSync:string|null;hourlyObserved:boolean;syncMinutes?:30|60;cadenceObserved?:boolean};
};
export type EventDraft = { title: string; start: string; end: string; location?: string; description?: string; calendarKey: string; type?: 'pro'|'perso'; requestId?: string };
export const INTERNAL = 'hplus';
export const CALENDAR_ACCENT = '#A8D9D0';
export function calendarKey(sourceId: string, calendarId: string) { return sourceId + ':' + encodeURIComponent(calendarId); }
export function overlaps(start: string, end: string, from: string, to: string) {
  return Date.parse(start) < Date.parse(to) && Date.parse(end) > Date.parse(from);
}
export function normalizePrefs(value: unknown): WorkspacePreferences {
  const x = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const safe = (v: unknown) => Array.isArray(v) ? [...new Set(v.filter((s): s is string => typeof s === 'string' && s.length <= 2048))].slice(0, 100) : [];
  const links:Record<string,string>={};
  if(x.linkedIphoneCalendars&&typeof x.linkedIphoneCalendars==='object'&&!Array.isArray(x.linkedIphoneCalendars)){
    for(const [key,target] of Object.entries(x.linkedIphoneCalendars).slice(0,50)){
      if(key.startsWith('iphone-v2:')&&key.length<=2048&&typeof target==='string'&&target.length<=2048&&target!==key)links[key]=target;
    }
  }
  return { linkedIphoneCalendars:links, defaultCalendar: typeof x.defaultCalendar === 'string' && x.defaultCalendar.length <= 2048 ? x.defaultCalendar : INTERNAL,
    hidden: safe(x.hidden), ignoredForAvailability: safe(x.ignoredForAvailability), schoolZone:schoolZone(x.schoolZone) };
}
export function validRange(start: string, end: string, maxDays = 93) {
  const a = Date.parse(start), b = Date.parse(end);
  return Number.isFinite(a) && Number.isFinite(b) && a < b && b - a <= maxDays * 86400000;
}
export function validateDraft(input: unknown): EventDraft {
  if (!input || typeof input !== 'object') throw new Error('Rendez-vous manquant.');
  const d = input as Record<string, unknown>;
  if (typeof d.title !== 'string' || !d.title.trim() || d.title.length > 200) throw new Error('Indique un titre (200 caractères maximum).');
  if (typeof d.start !== 'string' || typeof d.end !== 'string' || !validRange(d.start,d.end,7)) throw new Error('Dates ou durée invalides.');
  if (typeof d.calendarKey !== 'string' || d.calendarKey.length > 2048) throw new Error('Calendrier invalide.');
  return { title:d.title.trim(), start:new Date(d.start).toISOString(), end:new Date(d.end).toISOString(), calendarKey:d.calendarKey,
    location:typeof d.location==='string'?d.location.slice(0,500):'', description:typeof d.description==='string'?d.description.slice(0,4000):'',
    type:d.type==='perso'?'perso':'pro',requestId:typeof d.requestId==='string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(d.requestId)?d.requestId.toLowerCase():undefined };
}
export function localDay(iso: string | Date, zone: string) {
  const p=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(iso));
  return ['year','month','day'].map(k=>p.find(x=>x.type===k)?.value).join('-');
}
export function addDay(key: string, count: number) {
  const d=new Date(key+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+count);return d.toISOString().slice(0,10);
}
// Find the UTC instant matching the wall clock, including DST. Reject impossible local times.
export function wallTime(day: string, time: string, zone: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)||!/^\d{2}:\d{2}$/.test(time)) throw new Error('Date ou heure invalide.');
  const target=Date.parse(day+'T'+time+':00Z');if(!Number.isFinite(target))throw new Error('Date invalide.');
  let instant=target;
  const fmt=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  const parts=(ms:number)=>{const p=fmt.formatToParts(new Date(ms));const get=(k:string)=>p.find(x=>x.type===k)?.value;return get('year')+'-'+get('month')+'-'+get('day')+'T'+get('hour')+':'+get('minute');};
  for(let i=0;i<4;i++){const actual=Date.parse(parts(instant)+':00Z');if(actual===target)break;instant+=target-actual;}
  if(parts(instant)!==day+'T'+time)throw new Error('Cette heure locale n’existe pas (changement d’heure).');
  return new Date(instant).toISOString();
}
export function rangeForDay(day:string, zone:string, days=1) {return {start:wallTime(day,'00:00',zone),end:wallTime(addDay(day,days),'00:00',zone)};}
export function clock(iso:string,zone:string){return new Intl.DateTimeFormat('fr-FR',{timeZone:zone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(iso));}
export function dateLabel(iso:string,zone:string){return new Intl.DateTimeFormat('fr-FR',{timeZone:zone,weekday:'short',day:'numeric',month:'short'}).format(new Date(iso));}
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
// One policy for occupation, assistant proposals and confirmation conflicts.
export function blocksAvailability(event:WorkspaceEvent,zone:string,ignored:readonly string[]=[]):boolean {
  return event.blocking&&!ignored.includes(event.calendarKey)&&!isExtendedEvent(event,zone);
}
export type WorkingHours = { day_start_time:string;day_end_time:string;lunch_start_time:string|null;lunch_end_time:string|null;minimum_buffer_minutes:number;allow_meetings_on_weekends:boolean;protected_time_blocks?:Array<Record<string,unknown>> };
export function freeSlots(events:WorkspaceEvent[], from:string,to:string,zone:string,prefs:WorkingHours, duration:number, ignored:string[] = [],max=20) {
  if(!validRange(from,to)||!Number.isFinite(duration)||duration<5||duration>720)return [];
  const buffer=Math.max(0,Math.min(180,Number(prefs.minimum_buffer_minutes)||0))*60000;
  const busy=events.filter(e=>blocksAvailability(e,zone,ignored)).map(e=>[Date.parse(e.start)-buffer,Date.parse(e.end)+buffer]);
  const slots:{start:string;end:string}[]=[];
  for(let day=localDay(from,zone);day<=localDay(to,zone);day=addDay(day,1)){
    const weekday=new Date(day+'T12:00:00Z').getUTCDay();if(!prefs.allow_meetings_on_weekends&&[0,6].includes(weekday))continue;
    const start=Math.max(Date.parse(from),Date.parse(wallTime(day,prefs.day_start_time.slice(0,5),zone)));
    const end=Math.min(Date.parse(to),Date.parse(wallTime(day,prefs.day_end_time.slice(0,5),zone)));
    const blocks=[...busy];
    const add=(a:unknown,b:unknown)=>{if(typeof a==='string'&&typeof b==='string')blocks.push([Date.parse(wallTime(day,a.slice(0,5),zone)),Date.parse(wallTime(day,b.slice(0,5),zone))]);};
    add(prefs.lunch_start_time,prefs.lunch_end_time);
    for(const p of prefs.protected_time_blocks||[])add(p.startTime,p.endTime);
    for(let t=Math.ceil(start/900000)*900000;t+duration*60000<=end;t+=900000){
      const finish=t+duration*60000;
      if(blocks.some(([a,b])=>t<b&&finish>a))continue;
      slots.push({start:new Date(t).toISOString(),end:new Date(finish).toISOString()});
      if(slots.length>=max)return slots;
      t=finish-900000; // non-overlapping suggestions
    }
  }
  return slots;
}

export function informationalCalendar(label:string){
  return /anniversaire|birthday|jours? férié|holiday|fêtes? \(/i.test(label);
}
export function pastelAccent(value:string|undefined,provider:string,label=''){
  const names:Record<string,string>={lightblue:'#5794df',lightgreen:'#65a857',lightorange:'#dc903e',lightgray:'#999fa9',lightyellow:'#d8ba36',lightteal:'#4aa8aa',lightpink:'#d97f9e',lightbrown:'#a98e74',lightred:'#d64450',maxcolor:'#9a80cb'};
  const fallback=/anniversaire|birthday/i.test(label)?'#e5939b':/jours? férié|holiday/i.test(label)?'#af8adb':/clara/i.test(label)?'#679dda':/commerciaux/i.test(label)?'#de935c':/famille/i.test(label)?'#d8b64e':provider==='microsoft'?'#65a857':provider==='icloud'?'#d8b64e':provider==='google'?'#ddb980':'#71bdb1';
  const raw=names[(value||'').toLowerCase()]||value||'';
  const hex=/^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/i.test(raw)?raw.slice(0,7):fallback;
  return '#'+[1,3,5].map(i=>Math.round(parseInt(hex.slice(i,i+2),16)*0.58+255*0.42).toString(16).padStart(2,'0')).join('');
}


// Never infer a connection from a shared display name. An explicitly linked
// iPhone snapshot is replaced only after a successful authoritative read.
export function suppressedIphoneKeys(calendars: CalendarChoice[], links: Record<string,string>, liveRead: ReadonlySet<string>) {
  const direct=new Set(calendars.filter(c=>['icloud','microsoft','google'].includes(c.provider)&&liveRead.has(c.key)).map(c=>c.key));
  return calendars.filter(c=>c.provider==='iphone'&&direct.has(links[c.key])).map(c=>c.key);
}
export function eventMatchesDraft(event:Pick<WorkspaceEvent,'title'|'start'|'end'|'location'|'description'>, draft:EventDraft) {
  return event.title===draft.title&&Date.parse(event.start)===Date.parse(draft.start)&&Date.parse(event.end)===Date.parse(draft.end)&&event.location===(draft.location||'')&&event.description===(draft.description||'');
}

export function exactDuplicate(events:WorkspaceEvent[], draft:EventDraft) {
  return events.find(e=>e.calendarKey===draft.calendarKey&&!e.allDay&&eventMatchesDraft(e,draft));
}
