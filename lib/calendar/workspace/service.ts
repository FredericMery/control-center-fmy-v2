import { db, CalendarError } from './serverAuth';
import { getSchedulingPreferences } from '@/lib/calendar/availability';
import { createInternalEvent,updateInternalEvent,deleteInternalEvent } from '@/lib/calendar/eventService';
import type { CalendarSource, CalendarEvent } from '@/lib/calendar/types';
import { INTERNAL, normalizePrefs, overlaps, blocksAvailability, informationalCalendar, suppressedIphoneKeys,eventMatchesDraft,exactDuplicate, type WorkspaceEvent, type CalendarChoice, type WorkspaceData, type EventDraft, type IphoneCoverage } from './model';
import { providerClient } from './provider';
import { isLiveSource,isICloudSource } from './icloudCredentials';
import { bridgeCalendar,bridgeView } from './iphoneSyncModel';
import { isMultiSource,multiView,workspaceLegacyBridges,readMulti,observedHourly,configuredCadence,observedCadence } from './iphoneMultiModel';
const internal:CalendarChoice={key:INTERNAL,sourceId:null,calendarId:null,provider:'hplus',label:'H+ · Interne',writable:true,primary:false};
function fromInternal(e:CalendarEvent):WorkspaceEvent{
  return {id:e.id,calendarKey:e.source_provider==='hplus'?INTERNAL:'legacy:'+e.source_provider,remoteId:null,version:e.updated_at,title:e.title,start:e.start_at,end:e.end_at,allDay:e.all_day,blocking:e.is_blocking,location:e.location||'',description:e.description||'',editable:e.source_provider==='hplus'&&!e.is_read_only&&!e.all_day,provider:e.source_provider};
}
export async function activeSources(userId:string){
  const {data,error}=await db.from('calendar_sources').select('*').eq('user_id',userId).eq('is_enabled',true);
  if(error)throw new CalendarError('Impossible de charger les comptes.',502);
  return (data||[]) as CalendarSource[];
}
export async function workspace(userId:string,range?:{start:string;end:string}):Promise<WorkspaceData>{
  const prefs=await getSchedulingPreferences(userId);
  const preferences=normalizePrefs(prefs.metadata?.agenda_workspace);
  const sources=await activeSources(userId), calendars:CalendarChoice[]=[internal],events:WorkspaceEvent[]=[],warnings:string[]=[],additionalOccupationWarnings:string[]=[];
  const external=sources.filter(isLiveSource);
  const bridges=workspaceLegacyBridges(sources,preferences);
  for(const source of bridges){
    const cal=bridgeCalendar(source);calendars.push(cal);
    if(range){const view=bridgeView(source,range);events.push(...view.events);if(!preferences.ignoredForAvailability.includes(cal.key))warnings.push(...view.warnings);else additionalOccupationWarnings.push(...view.warnings);}
  }
  const multi=sources.filter(isMultiSource),iphoneCoverage:IphoneCoverage[]=[],iphoneCoverageWarnings:string[]=[];
  const multiWarnings:ReturnType<typeof multiView>['warnings']=[];
  const liveRead=new Set<string>();
  let iphoneSyncSeverity:'ok'|'stale'|'warning'|'error'='ok';
  const iphoneSync=multi.length?{lastSync:multi[0].last_sync_at||null,hourlyObserved:observedHourly(readMulti(multi[0])),syncMinutes:configuredCadence(readMulti(multi[0])),cadenceObserved:observedCadence(readMulti(multi[0]))}:undefined;
  for(const source of multi){
    const view=multiView(source,range);calendars.push(...view.calendars);events.push(...view.events);
    iphoneCoverage.push(...view.coverage);
    multiWarnings.push(...view.warnings);
  }
  // No automatic writes to the shared database: live reads are authoritative and do not duplicate imported events.
  await Promise.all(external.map(async s=>{
    try{
      const client=await providerClient(s);const cs=await client.listCalendars();calendars.push(...cs);
      if(!range){for(const c of cs)liveRead.add(c.key);return;}
      // Batches limit upstream load. Calendar selection for display never removes it from conflict checks.
      for(let i=0;i<cs.length;i+=5){
        await Promise.all(cs.slice(i,i+5).map(async c=>{
          try{events.push(...await client.list(c,range.start,range.end,prefs.timezone));liveRead.add(c.key);}
          catch{warnings.push('Lecture impossible : '+c.label+'.');}
        }));
      }
    }catch{warnings.push('Connexion à '+s.label+' indisponible. Vérifie les paramètres.');}
  }));
  const suppressed=suppressedIphoneKeys(calendars,preferences.linkedIphoneCalendars||{},liveRead);
  const suppressedSet=new Set(suppressed);
  const applicableWarnings=multiWarnings.filter(w=>!suppressedSet.has(w.key));
  iphoneCoverageWarnings.push(...applicableWarnings.filter(w=>w.kind==='coverage').map(w=>w.message));
  if(applicableWarnings.some(w=>w.kind==='error'))iphoneSyncSeverity='error';
  else if(applicableWarnings.some(w=>w.kind==='pending'))iphoneSyncSeverity='warning';
  else if(applicableWarnings.some(w=>w.kind==='stale'))iphoneSyncSeverity='stale';
  warnings.push(...applicableWarnings.filter(w=>!preferences.ignoredForAvailability.includes(w.key)).map(w=>w.message));
  additionalOccupationWarnings.push(...applicableWarnings.filter(w=>preferences.ignoredForAvailability.includes(w.key)).map(w=>w.message));
  if(range){
    let offset=0;
    for(;;){
      const {data,error}=await db.from('calendar_events').select('*').eq('user_id',userId).is('deleted_at',null).neq('status','cancelled').lt('start_at',range.end).gt('end_at',range.start).order('start_at').order('id').range(offset,offset+499);
      if(error)throw new CalendarError('Impossible de charger les rendez-vous H+.',502);
      for(const row of (data||[]) as CalendarEvent[]){
        // Outlook/Google live calendars replace their old cached rows only when an active account exists.
        if(external.some(s=>!isICloudSource(s)&&s.provider===row.source_provider))continue;
        if(row.source_provider==='microsoft'||row.source_provider==='google'){
          if(!warnings.includes('Certains événements sont issus d’une ancienne synchronisation.'))warnings.push('Certains événements sont issus d’une ancienne synchronisation.');
        }
        const e=fromInternal(row);events.push(e);
        if(e.calendarKey!==INTERNAL&&!calendars.some(c=>c.key===e.calendarKey))calendars.push({key:e.calendarKey,sourceId:null,calendarId:null,provider:e.provider,label:e.provider==='blackwaves'?'Black Waves':e.provider+' · Historique',writable:false,primary:false});
      }
      if(!data||data.length<500)break;
      offset+=500;
      if(offset>=10000){warnings.push('Trop d’événements pour garantir une recherche exhaustive.');break;}
    }
    for(const s of sources.filter(s=>!isLiveSource(s))){
      if(s.provider==='blackwaves')warnings.push('Black Waves : événements de la dernière synchronisation, pas de vérification en direct.');
      else if(s.provider!=='hplus'&&s.provider!=='manual')warnings.push('Source non vérifiée : '+s.label+'.');
    }
  }
  calendars.sort((a,b)=>a.key===INTERNAL?-1:b.key===INTERNAL?1:a.provider.localeCompare(b.provider)||Number(b.primary)-Number(a.primary)||a.label.localeCompare(b.label));
  if(!prefs.metadata?.agenda_workspace){
    const first=calendars.find(c=>c.provider==='microsoft'&&c.primary&&c.writable)||calendars.find(c=>c.provider==='google'&&c.primary&&c.writable)||calendars.find(c=>c.provider==='icloud'&&c.writable);
    if(first)preferences.defaultCalendar=first.key;
    preferences.ignoredForAvailability=calendars.filter(c=>c.key!==preferences.defaultCalendar&&informationalCalendar(c.label)).map(c=>c.key);
  }
  events.sort((a,b)=>a.start.localeCompare(b.start)||a.id.localeCompare(b.id));
  return {calendars,events:events.filter(e=>!suppressedSet.has(e.calendarKey)),suppressedIphoneKeys:suppressed,warnings,occupationWarnings:[...new Set([...warnings,...additionalOccupationWarnings])],preferences,preferencesConfigured:!!prefs.metadata?.agenda_workspace,timezone:prefs.timezone,iphoneSync,iphoneCoverage:iphoneCoverage.filter(c=>!suppressedSet.has(c.key)),iphoneCoverageWarnings,iphoneSyncSeverity,accounts:[...new Set([...external.map(s=>isICloudSource(s)?'icloud':s.provider),...bridges.map(()=> 'iphone'),...multi.map(()=> 'iphone')])],checkedAt:new Date().toISOString()};
}
export async function saveWorkspacePreferences(userId:string,value:unknown){
  const next=normalizePrefs(value);const view=await workspace(userId);
  if(value&&typeof value==='object'&&!('schoolZone' in value))next.schoolZone=view.preferences.schoolZone;
  if(value&&typeof value==='object'&&!('linkedIphoneCalendars' in value))next.linkedIphoneCalendars=view.preferences.linkedIphoneCalendars;
  for(const [key,target] of Object.entries(next.linkedIphoneCalendars||{})){
    // Existing links can survive temporary disconnections; new ones must be verified.
    if(view.preferences.linkedIphoneCalendars?.[key]===target)continue;
    if(!view.calendars.some(c=>c.key===key&&c.provider==='iphone')||!view.calendars.some(c=>c.key===target&&['icloud','microsoft','google'].includes(c.provider)))throw new CalendarError('Choisis deux calendriers existants à associer.');
  }
  if(!view.calendars.some(c=>c.key===next.defaultCalendar&&c.writable))throw new CalendarError('Choisis un calendrier modifiable.');
  if(next.ignoredForAvailability.includes(next.defaultCalendar))throw new CalendarError('Le calendrier par défaut doit compter dans les disponibilités.');
  const prefs=await getSchedulingPreferences(userId);
  const {error}=await db.from('scheduling_preferences').upsert({user_id:userId,metadata:{...prefs.metadata,agenda_workspace:next}},{onConflict:'user_id'});
  if(error)throw new CalendarError('Impossible d’enregistrer les préférences.',502);return next;
}
export async function mutateWorkspace(userId:string,action:'create'|'update'|'delete',draft:EventDraft|null,identity:{calendarKey:string;id:string|null;remoteId:string|null;version:string|null},allowConflict:boolean){
  // Read current range before writes. Conflicts and partial coverage must be explicitly acknowledged.
  const view=await workspace(userId,draft?{start:draft.start,end:draft.end}:undefined);
  const key=draft?.calendarKey||identity.calendarKey;
  const cal=view.calendars.find(c=>c.key===key);
  if(!cal?.writable)throw new CalendarError('Ce calendrier est absent ou en lecture seule.',403);
  if(action!=='create'&&identity.calendarKey!==key)throw new CalendarError('Le déplacement entre calendriers n’est pas encore pris en charge.');
  // Internal requests use the same unique source identity as imported providers.
  if(action==='create'&&key===INTERNAL&&draft?.requestId){
    const {data,error}=await db.from('calendar_events').select('*').eq('user_id',userId).eq('source_provider','hplus').eq('source_event_id',draft.requestId).maybeSingle();
    if(error)throw new CalendarError('Création non vérifiée. Réessaie.',502);
    if(data){const existing=fromInternal(data as CalendarEvent);if(data.deleted_at||!eventMatchesDraft(existing,draft))throw new CalendarError('Cette demande a déjà été utilisée. Actualise ton agenda.',409);return {event:existing};}
  }
  if(action==='create'&&draft){
    const duplicate=exactDuplicate(view.events,draft);
    if(duplicate)return {event:duplicate,alreadyExists:true};
  }
  const conflicts=draft?view.events.filter(e=>blocksAvailability(e,view.timezone,view.preferences.ignoredForAvailability)&&(action==='create'||e.id!==identity.id)&&overlaps(e.start,e.end,draft.start,draft.end)):[];
  if(draft&&!allowConflict&&(conflicts.length||view.warnings.length))return {requiresConfirmation:true,conflicts:conflicts.slice(0,8).map(e=>({title:e.title,start:e.start,end:e.end})),warnings:view.warnings};
  if(key===INTERNAL){
    if(action==='create'){
      const d=draft!;
      const e=await createInternalEvent(userId,{user_id:userId,source_provider:'hplus',source_event_id:d.requestId||null,title:d.title,start_at:d.start,end_at:d.end,timezone:view.timezone,location:d.location||null,description:d.description||null,planner_type:d.type,category:d.type,event_type:d.type==='perso'?'personal':'meeting',status:'confirmed',is_blocking:true});
      return {event:fromInternal(e)};
    }
    const {data,error}=await db.from('calendar_events').select('*').eq('id',identity.id).eq('user_id',userId).is('deleted_at',null).maybeSingle();
    if(error||!data)throw new CalendarError('Rendez-vous introuvable.',404);
    const current=fromInternal(data as CalendarEvent);
    if(!current.editable||current.calendarKey!==INTERNAL)throw new CalendarError('Ce rendez-vous ne peut pas être modifié ici.',403);
    if(!identity.version||current.version!==identity.version)throw new CalendarError('Ce rendez-vous a changé. Actualise ton agenda.',409);
    if(action==='delete'){await deleteInternalEvent(userId,current.id);return {event:null};}
    const d=draft!;
    const e=await updateInternalEvent(userId,current.id,{title:d.title,start_at:d.start,end_at:d.end,location:d.location||null,description:d.description||null});
    return {event:fromInternal(e)};
  }
  const sources=await activeSources(userId),source=sources.find(s=>s.id===cal.sourceId);
  if(!source)throw new CalendarError('Compte non connecté.',403);
  const client=await providerClient(source);
  return {event:await client.mutate(action,cal,draft,identity.remoteId,identity.version,view.timezone)};
}

