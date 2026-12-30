'use client';
import {useCallback,useEffect,useMemo,useRef,useState,type CSSProperties,type FormEvent,type ReactNode} from 'react';
import Link from 'next/link';
import {useAuthStore} from '@/store/authStore';
import {addDay,clock,dateLabel,localDay,overlaps,rangeForDay,wallTime,type WorkingHours,type WorkspaceEvent,type WorkspaceData} from '@/lib/calendar/workspace/model';
import {agendaFilterKeys,displayedOccupation,eventsForSelection,iphoneDayCovered,isExtendedEvent,occupationAccent} from '@/lib/calendar/workspace/occupation';
import {schoolZone,publishedSchoolHolidays,schoolHolidayOn,schoolHolidayIcon,type SchoolHoliday} from '@/lib/calendar/workspace/schoolHolidays';
import {weekLayout} from '@/lib/calendar/workspace/monthLayout';
import EventEditor,{type Seed} from './EventEditor';
import AgendaVoice,{type AgendaAnswer} from './AgendaVoice';
import AgendaRealtimeVoice from './AgendaRealtimeVoice';
import {readWorkspace,workspaceRequest} from './workspaceClient';
import styles from './Workspace.module.css';
import ux from './AgendaExperience.module.css';

type Mode='week'|'month';
const initialZone='Europe/Paris';
const color=(p:string)=>p==='microsoft'?'#A7BDEB':p==='google'?'#E8CF9A':p==='hplus'||p==='iphone'?'#A8D9D0':'#CDBDEC';
function startWeek(day:string){const w=new Date(day+'T12:00Z').getUTCDay();return addDay(day,-((w+6)%7));}
const label=(d:string)=>new Intl.DateTimeFormat('fr-FR',{weekday:'long',day:'numeric',month:'long',timeZone:'UTC'}).format(new Date(d+'T12:00Z'));
const shortDay=(d:string)=>new Intl.DateTimeFormat('fr-FR',{day:'numeric',month:'short',timeZone:'UTC'}).format(new Date(d+'T12:00Z'));
const monthLabel=(d:string)=>new Intl.DateTimeFormat('fr-FR',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(d+'T12:00Z'));
function duration(n:number){const m=Math.round(n);return Math.floor(m/60)+' h'+(m%60?' '+String(m%60).padStart(2,'0'):'');}
type Range={start:string;end:string};
function useRange(uid:string|undefined,range:Range|null,refresh:number){
  const key=uid+'|'+range?.start+'|'+range?.end, start=range?.start,end=range?.end;
  const [result,setResult]=useState<{key:string;data:WorkspaceData|null;error:string}|null>(null);
  const [pending,setPending]=useState(true);
  useEffect(()=>{
    if(!uid||!start||!end)return;
    let active=true;setPending(true);
    readWorkspace({start,end}).then(data=>{if(active)setResult({key,data,error:''});}).catch(e=>{if(active)setResult(previous=>({key,data:previous?.key===key?previous.data:null,error:e instanceof Error?e.message:'Agenda indisponible.'}));}).finally(()=>{if(active)setPending(false);});
    return()=>{active=false;};
  },[uid,start,end,key,refresh]);
  return {data:result?.key===key?result.data:null,error:result?.key===key?result.error:'',loading:!!range&&(pending||result?.key!==key)};
}
function DayDialog({title,onClose,children}:{title:string;onClose:()=>void;children:ReactNode}){
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const dialog=ref.current;if(dialog&&!dialog.open)dialog.showModal();const old=document.body.style.overflow;document.body.style.overflow='hidden';return()=>{document.body.style.overflow=old;};},[]);
  return <dialog ref={ref} className={ux.dayDialog} aria-labelledby="agenda-day-title" onCancel={e=>{e.preventDefault();onClose();}} onClick={e=>{if(e.target===e.currentTarget)onClose();}}>
    <div className={ux.daySheet}><div className={ux.daySheetHeader}><h2 id="agenda-day-title">{title}</h2><button className={ux.roundButton} aria-label="Fermer la journée" onClick={onClose}>×</button></div>{children}</div>
  </dialog>;
}
export default function AgendaWorkspace(){
  const uid=useAuthStore(s=>s.user?.id);
  const [zone,setZone]=useState(initialZone),[day,setDay]=useState(()=>localDay(new Date(),initialZone)),[mode,setMode]=useState<Mode>('month');
  const [refresh,setRefresh]=useState(0),[detailDay,setDetailDay]=useState<string|null>(null),[selection,setSelection]=useState<string[]|null|undefined>(undefined);
  const [hoursResult,setHoursResult]=useState<{uid:string;hours:WorkingHours|null}|null>(null);
  const [editor,setEditor]=useState<{event?:WorkspaceEvent;seed?:Seed}|null>(null);
  const [prompt,setPrompt]=useState(''),[answer,setAnswer]=useState<AgendaAnswer|null>(null),[asking,setAsking]=useState(false),[askError,setAskError]=useState(''),[voice,setVoice]=useState<false|'realtime'|'fallback'>(false);
  const askSeq=useRef(0),requesting=useRef(false);
  const today=localDay(new Date(),zone);
  const first=mode==='month'?startWeek(day.slice(0,7)+'-01'):startWeek(day);
  const days=useMemo(()=>Array.from({length:mode==='month'?42:7},(_,i)=>addDay(first,i)),[first,mode]);
  const range=useMemo(()=>rangeForDay(first,zone,days.length),[first,zone,days.length]);
  const todayRange=useMemo(()=>rangeForDay(today,zone),[today,zone]);
  const detailRange=useMemo(()=>detailDay&&detailDay!==today?rangeForDay(detailDay,zone):null,[detailDay,today,zone]);
  const month=useRange(uid,range,refresh), current=useRange(uid,todayRange,refresh), detail=useRange(uid,detailRange,refresh);
  const data=month.data?.timezone===zone?month.data:null;
  const todayData=current.data?.timezone===zone?current.data:null;
  const exact=detailDay===today?current:detail;
  const exactData=exact.data?.timezone===zone?exact.data:null;
  const hours=hoursResult?.uid===uid?hoursResult?.hours||null:null;
  const reload=useCallback(()=>setRefresh(v=>v+1),[]);
  useEffect(()=>{setAnswer(null);setEditor(null);setVoice(false);setDetailDay(null);setSelection(undefined);setPrompt('');setAskError('');askSeq.current++;requesting.current=false;setAsking(false);},[uid]);
  useEffect(()=>{if(!uid)return;let active=true;workspaceRequest('/api/calendar/preferences').then(p=>{if(active)setHoursResult({uid,hours:p?.preferences||null});}).catch(()=>{if(active)setHoursResult({uid,hours:null});});return()=>{active=false;};},[uid,refresh]);
  useEffect(()=>{const next=month.data?.timezone||current.data?.timezone;if(next&&next!==zone)setZone(next);},[month.data,current.data,zone]);
  useEffect(()=>{if(!uid)return;let last=Date.now();const focus=()=>{if(document.visibilityState==='visible'&&Date.now()-last>=1000){last=Date.now();reload();}};const restore=(e:PageTransitionEvent)=>{if(e.persisted){last=0;focus();}};const t=window.setInterval(focus,120000);window.addEventListener('focus',focus);window.addEventListener('pageshow',restore);document.addEventListener('visibilitychange',focus);return()=>{clearInterval(t);window.removeEventListener('focus',focus);window.removeEventListener('pageshow',restore);document.removeEventListener('visibilitychange',focus);};},[uid,reload]);
  const settingsView=([todayData,data,exactData].filter((v):v is WorkspaceData=>v!==null).sort((a,b)=>b.checkedAt.localeCompare(a.checkedAt)))[0];
  const holidayZone=schoolZone(settingsView?.preferences.schoolZone);
  const [holidayData,setHolidayData]=useState<{zone:string;periods:SchoolHoliday[]}|null>(null);
  useEffect(()=>{if(holidayZone==='none')return;const controller=new AbortController();fetch('/api/calendar/school-holidays?zone='+holidayZone,{signal:controller.signal}).then(r=>r.ok?r.json():null).then(r=>{if(!controller.signal.aborted&&Array.isArray(r?.periods))setHolidayData({zone:holidayZone,periods:r.periods});}).catch(()=>{});return()=>controller.abort();},[holidayZone]);
  const holidays=holidayData?.zone===holidayZone?holidayData.periods:publishedSchoolHolidays(holidayZone);
  // Avoid reintroducing a just-archived iPhone calendar from an older month/day response.
  const latestIphoneKeys=new Set(settingsView?.calendars.filter(c=>c.provider==='iphone').map(c=>c.key)||[]);
  const calendars=[...new Map([...(todayData?.calendars||[]),...(data?.calendars||[]),...(exactData?.calendars||[])].map(c=>[c.key,c])).values()].filter(c=>c.provider!=='iphone'||latestIphoneKeys.has(c.key));
  const hidden=settingsView?.preferences.hidden||[];
  const keys=calendars.map(c=>c.key);
  const configuredSelection=agendaFilterKeys(keys,hidden);
  const activeSelection=agendaFilterKeys(keys,hidden,selection);
  const selectedCount=activeSelection.length;
  const allSelected=selectedCount===calendars.length;
  function toggleCalendar(key:string){setSelection(old=>{const current=agendaFilterKeys(keys,hidden,old);const next=current.includes(key)?current.filter(k=>k!==key):[...current,key];return next.length===keys.length?null:next;});}
  const calendarColor=(key:string,provider:string)=>calendars.find(c=>c.key===key)?.color||color(provider);
  const eventsFor=(view:WorkspaceData|null,d:string,selected:readonly string[]|null)=>{const r=rangeForDay(d,zone);return eventsForSelection(view?.events||[],selected).filter(e=>overlaps(e.start,e.end,r.start,r.end)).sort((a,b)=>Date.parse(a.start)-Date.parse(b.start)||Date.parse(a.end)-Date.parse(b.end));};
  const warningsFor=(view:WorkspaceData|null)=>view?.occupationWarnings||view?.warnings||[];
  // A requested date outside a rolling iPhone window is not a sync failure.
  // Keep the original server warnings for availability/conflict checks.
  const syncWarningsFor=(view:WorkspaceData|null)=>warningsFor(view).filter(w=>!view?.iphoneCoverageWarnings?.includes(w));
  const covered=(view:WorkspaceData|null,d:string,selected:readonly string[]|null)=>!!view&&iphoneDayCovered(d,zone,view.iphoneCoverage,selected);
  const todayItems=eventsFor(todayData,today,configuredSelection), todayTimed=todayItems.filter(e=>!isExtendedEvent(e,zone)), todayExtended=todayItems.length-todayTimed.length;
  const nextToday=todayTimed.find(e=>Date.parse(e.end)>Date.now());
  const todayCovered=covered(todayData,today,configuredSelection);
  const todayStats=todayData&&hours&&todayCovered?displayedOccupation(today,zone,hours,todayData.events,configuredSelection):null;
  const todayPartial=!!current.error||!todayCovered||syncWarningsFor(todayData).length>0;
  const monthWarnings=syncWarningsFor(data);
  const monthPartial=!!month.error||monthWarnings.length>0;
  const monthUncovered=!!data&&days.some(d=>!covered(data,d,activeSelection));
  const monthError=!!month.error||data?.iphoneSyncSeverity==='error'||monthWarnings.some(w=>/^Lecture impossible|^Connexion à .* indisponible/.test(w));
  const monthStatus=month.loading?'Actualisation…':monthError?'Erreur de synchronisation':monthPartial?(data?.iphoneSyncSeverity==='stale'?'Synchronisation ancienne':'Synchronisation à vérifier'):data?'Synchronisé':'Connexion à vérifier';
  const monthState=month.loading?'loading':monthError?'error':monthPartial||!data?'warning':'ok';
  const detailView=exactData||data;
  const detailItems=detailDay?eventsFor(detailView,detailDay,activeSelection):[];
  const detailCovered=!!detailDay&&covered(detailView,detailDay,activeSelection);
  const detailStats=detailDay&&detailView&&hours&&detailCovered?displayedOccupation(detailDay,zone,hours,detailView.events,activeSelection):null;
  const detailPartial=!exactData||!!exact.error||!detailCovered||syncWarningsFor(exactData).length>0;
  function move(delta:number){if(mode==='month'){const d=new Date(day.slice(0,7)+'-01T12:00Z');d.setUTCMonth(d.getUTCMonth()+delta);setDay(d.toISOString().slice(0,10));}else setDay(addDay(day,delta*7));}
  function openNew(d=detailDay||today){const s=wallTime(d,'09:00',zone),start=d===today&&Date.parse(s)<Date.now()?new Date(Math.ceil(Date.now()/1800000)*1800000).toISOString():s;setEditor({seed:{start,end:new Date(Date.parse(start)+1800000).toISOString()}});}
  const askAgenda=useCallback(async(value:string):Promise<AgendaAnswer>=>workspaceRequest('/api/calendar/workspace/ask','POST',{prompt:value}),[]);
  async function ask(value=prompt){if(!value.trim()||requesting.current)return;const ticket=++askSeq.current;requesting.current=true;setPrompt(value);setAsking(true);setAskError('');setAnswer(null);try{const a=await askAgenda(value);if(askSeq.current===ticket)setAnswer(a);}catch(e){if(askSeq.current===ticket)setAskError(e instanceof Error?e.message:'Assistant indisponible.');}finally{if(askSeq.current===ticket){requesting.current=false;setAsking(false);}}}
  const renderEvent=(e:WorkspaceEvent,d:string)=>{
    const extended=isExtendedEvent(e,zone),startDay=localDay(e.start,zone),endDay=localDay(e.end,zone);
    const dateRange=shortDay(startDay)+(startDay===endDay?'':' – '+shortDay(endDay));
    return <button key={e.id+'-'+d} className={ux.event} data-extended={extended} onClick={()=>setEditor({event:e})} style={{'--event-accent':calendarColor(e.calendarKey,e.provider)} as CSSProperties}>
      <span className={ux.eventTime}>{extended?(e.allDay?'Journée':'Longue durée'):startDay<d?'Depuis':clock(e.start,zone)}<small>{extended?(e.allDay?'entière':dateRange):endDay>d?'→ '+shortDay(endDay):clock(e.end,zone)}</small></span><span className={ux.eventBody}><strong>{e.title}</strong><small><i className={ux.eventCalendarDot} aria-hidden="true"/>{calendars.find(c=>c.key===e.calendarKey)?.label||e.provider}{e.location?' · '+e.location:''}{!e.editable?' · Lecture seule':''}</small></span><span className={ux.chevron} aria-hidden="true">›</span>
    </button>;
  };
  const editorData=exactData||todayData||data;
  const plan=(s:Seed)=>{setVoice(false);setEditor({seed:s});};
  const percent=(stats:typeof todayStats)=>stats&&stats.workingMinutes>0?Math.round(stats.bookedMinutes/stats.workingMinutes*100):null;
  const renderOccupation=(stats:typeof todayStats,partial:boolean,heading:string,isCovered=true)=>{
    const p=percent(stats);
    return <div className={ux.occupancy} style={{'--load-accent':occupationAccent(p)} as CSSProperties}><div className={ux.occupationHeader}><span>{heading}{partial&&stats&&<small> · estimé</small>}</span><strong>{p===null?'—':p+'%'}</strong></div><div className={ux.progressTrack} role="img" aria-label={p===null?'Occupation indisponible':p+' %'+(partial?' estimé':'')}><span style={{width:(p??0)+'%'}}/></div><div className={ux.occupationDetails}><span>{stats?duration(stats.bookedMinutes)+' réservées':(isCovered?'Horaires indisponibles':'Période non synchronisée')}</span><span>{stats?(stats.workingMinutes===0?'Jour non travaillé':partial?duration(stats.workingMinutes)+' de travail':duration(stats.unbookedMinutes)+' non réservées'):' '}</span></div></div>;
  };
  const renderWarnings=(warnings:string[],error=false)=>!!warnings.length&&<details className={ux.warning} data-severity={error?'error':'warning'}><summary>{error?'Erreur de synchronisation':'Synchronisation à vérifier'} · {warnings.length} alerte{warnings.length>1?'s':''}</summary>{warnings.map((w,i)=><p key={i}>{w}</p>)}<Link href="/dashboard/agenda/connecteurs">Vérifier mes connexions ›</Link></details>;

  return <main className={styles.shell+' '+ux.shell}>
    <header className={ux.header}><div><p className={ux.kicker}>{label(today)}</p><h1>Agenda</h1></div><div className={ux.headerActions}><Link className={ux.roundButton} href="/dashboard/agenda/connecteurs" aria-label="Paramétrer mes calendriers">⚙</Link><button className={ux.add} onClick={()=>openNew(today)} disabled={!editorData}>＋ <span>RDV</span></button></div></header>
    <section className={ux.todayPanel} aria-label="Résumé d’aujourd’hui">
      <div className={ux.todayHead}><div className={ux.todayIdentity}><span className={ux.miniOrb} aria-hidden="true">✦</span><div><h2>Mon assistant</h2><p>Aujourd’hui · agendas paramétrés</p></div></div><button type="button" className={ux.voiceButton} disabled={!uid||asking} onClick={()=>setVoice('realtime')}>Parler ↗</button></div>
      {todayData?<><div className={ux.todayCount}><strong>{todayTimed.length}</strong><span> rendez-vous horaires{todayExtended>0?' · '+todayExtended+' événement'+(todayExtended>1?'s':'')+' longue durée':''}</span></div>
      {nextToday&&<div className={ux.nextEvent} style={{'--next-accent':calendarColor(nextToday.calendarKey,nextToday.provider)} as CSSProperties}><span style={{background:calendarColor(nextToday.calendarKey,nextToday.provider)}}/><div><small>{Date.parse(nextToday.start)<=Date.now()?'En cours':'Prochain rendez-vous'} · {clock(nextToday.start,zone)}</small><strong>{nextToday.title}</strong></div></div>}
      {!nextToday&&<p className={ux.todayStatus}>{todayPartial?'Aucun autre rendez-vous connu aujourd’hui.':'Aucun autre rendez-vous horaire aujourd’hui.'}</p>}
      {renderOccupation(todayStats,todayPartial,'Occupation du jour',todayCovered)}
      {todayPartial&&<p className={ux.estimateNote}>Résumé basé sur les données reçues. La disponibilité réelle reste à confirmer.</p>}</>:<p className={ux.todayStatus}>{current.error||'Chargement de ta journée…'}</p>}
      <form className={ux.askRow} onSubmit={(e:FormEvent)=>{e.preventDefault();void ask();}}><input aria-label="Question à l’assistant" placeholder="Suis-je libre demain à 14 h ?" value={prompt} onChange={e=>setPrompt(e.target.value)} maxLength={1000}/><button type="submit" disabled={!uid||asking||!prompt.trim()} aria-label="Envoyer">{asking?'…':'→'}</button></form>
      {askError&&<div role="alert" className={styles.error}>{askError}</div>}
      {answer&&<div className={ux.answer}><p>{answer.answer}</p>{answer.mode==='simple'&&<small>Interprétation locale (IA indisponible).</small>}{answer.warnings.map((w,i)=><small key={i}>{w}</small>)}{answer.slots.map(s=><button type="button" className={ux.slot} key={s.start} disabled={!editorData} onClick={()=>plan(s)}>{dateLabel(s.start,zone)} · {clock(s.start,zone)}–{clock(s.end,zone)} <span>Planifier ↗</span></button>)}{answer.events.map(e=>renderEvent(e,localDay(e.start,zone)))}</div>}
      <button className={ux.todayLink} onClick={()=>{setDay(today);setDetailDay(today);}}>Voir ma journée <span>›</span></button>
    </section>
    <section className={ux.calendarPanel} aria-label="Calendrier">
      <div className={ux.calendarTop}><details className={ux.filter}><summary><span className={ux.filterIcon} aria-hidden="true">☷</span>{allSelected?'Tous les calendriers':selectedCount+' calendrier'+(selectedCount!==1?'s':'')}<span aria-hidden="true">⌄</span></summary><div className={ux.filterOptions}><button className={ux.filterAll} aria-pressed={allSelected} onClick={()=>setSelection(null)}>Tous les calendriers <span>{allSelected?'✓':''}</span></button><button className={ux.filterAll} aria-pressed={selection===undefined} onClick={()=>setSelection(undefined)}>Sélection des paramètres <span>{selection===undefined?'✓':''}</span></button>{calendars.map(c=><label key={c.key}><span className={ux.filterColor} style={{background:calendarColor(c.key,c.provider)}}/><span>{c.label}</span><input type="checkbox" checked={activeSelection.includes(c.key)} onChange={()=>toggleCalendar(c.key)}/></label>)}</div></details><div className={ux.viewToggle}>{([['month','Mois'],['week','Sem.']] as const).map(([m,t])=><button key={m} aria-label={m==='month'?'Mois':'Semaine'} aria-pressed={mode===m} onClick={()=>setMode(m)}>{t}</button>)}</div></div>
      <div className={ux.dateHead}><div><h2>{mode==='month'?monthLabel(day):shortDay(first)+' – '+shortDay(days[6])}</h2></div><div className={ux.dateNav}><button className={ux.todayButton} onClick={()=>setDay(today)}>Aujourd’hui</button><button className={ux.nav} onClick={()=>move(-1)} aria-label="Précédent">‹</button><button className={ux.nav} onClick={()=>move(1)} aria-label="Suivant">›</button></div></div>
      <div className={ux.weekLabels}>{['Lun','Mar','Mer','Jeu','Ven','Sam','Dim'].map(t=><span key={t}>{t}</span>)}</div>
      <div className={ux.monthWeeks} data-mode={mode}>
        {Array.from({length:days.length/7},(_,week)=>{
          const weekDays=days.slice(week*7,week*7+7);
          const weekEvents=eventsForSelection(data?.events||[],activeSelection);
          const layout=weekLayout(weekDays,weekEvents,zone);
          return <div key={weekDays[0]} className={ux.monthWeek}>
            {weekDays.map((d,i)=>{
              const events=eventsFor(data,d,activeSelection),dayCovered=covered(data,d,activeSelection);
              const daily=data&&hours&&dayCovered?displayedOccupation(d,zone,hours,events,null):null,p=percent(daily);
              const holiday=schoolHolidayOn(d,holidays);
              const ghost=mode==='month'&&!d.startsWith(day.slice(0,7));
              return <button key={d} className={ux.monthDay} style={{gridColumn:i+1,'--load-accent':occupationAccent(p)} as CSSProperties} data-ghost={ghost} data-holiday={!!holiday} data-today={d===today} aria-current={d===today?'date':undefined} onClick={()=>setDetailDay(d)} aria-label={label(d)+(holiday?', vacances scolaires '+holiday.label:'')+', '+layout.totals[i]+' événements'+(p!==null?', '+p+' %'+(monthPartial?' estimé':''):!dayCovered?', période non synchronisée':'')}>
                <span className={ux.monthDate}><strong className={ux.monthNumber}>{Number(d.slice(8))}</strong>{holiday&&<span className={ux.holidayIcon} aria-hidden="true">{schoolHolidayIcon(holiday.label)}</span>}</span>
                <span className={ux.monthDayBottom}>{layout.overflow[i]>0&&<span className={ux.monthMore}>+{layout.overflow[i]}</span>}<span className={ux.cellPercent} data-estimated={monthPartial}>{p===null?(!dayCovered&&data?'—':''):p+'%'}</span>{p!==null&&<span className={ux.monthLoad}><i style={{width:Math.min(100,p)+'%'}}/></span>}</span>
              </button>;
            })}
            {layout.visible.map(({event,from,to,lane,continuesBefore,continuesAfter},i)=><span key={event.calendarKey+'-'+event.id+'-'+i} className={ux.monthEvent} data-extended={isExtendedEvent(event,zone)} data-before={continuesBefore} data-after={continuesAfter} style={{gridColumn:`${from+1} / ${to+2}`,gridRow:lane+2,'--event-accent':calendarColor(event.calendarKey,event.provider)} as CSSProperties} aria-hidden="true">{event.title}</span>)}
          </div>;
        })}
      </div>
      <div className={ux.calendarLegend}><span>Occupation · {selection===undefined?'agendas paramétrés':allSelected?'tous les agendas':'agendas filtrés'}</span>{monthPartial&&<span className={ux.estimateTag}>Estimations</span>}</div><div className={ux.loadLegend} aria-label="Échelle du taux d’occupation"><span><i style={{background:occupationAccent(20)}}/> 1–39 %</span><span><i style={{background:occupationAccent(50)}}/> 40–69 %</span><span><i style={{background:occupationAccent(80)}}/> 70–100 %</span></div>
      {holidayZone!=='none'&&<div className={ux.holidayLegend}><i/> Vacances scolaires · Zone {holidayZone}</div>}
      <div className={ux.connection}><div className={ux.connectionText}><span data-state={monthState} className={ux.statusDot}/><span>{monthStatus}</span></div><button onClick={reload} disabled={month.loading} aria-label="Actualiser les calendriers">↻ <span>Actualiser</span></button></div>
      {monthUncovered&&<p className={ux.estimateNote}>— : journée hors période synchronisée.</p>}
      {settingsView?.iphoneSync&&<p className={ux.estimateNote}>Dernier import iPhone : {settingsView.iphoneSync.lastSync?new Intl.DateTimeFormat('fr-FR',{dateStyle:'short',timeStyle:'short',timeZone:zone}).format(new Date(settingsView.iphoneSync.lastSync)):'en attente'}{settingsView.iphoneSync.cadenceObserved?' · Cadence '+(settingsView.iphoneSync.syncMinutes||60)+' min observée':settingsView.iphoneSync.hourlyObserved?' · Cadence horaire observée':''}</p>}
    </section>
    {month.error&&<div role="alert" className={styles.error}>{month.error}</div>}
    {renderWarnings(monthWarnings,monthError)}
    <footer className={ux.footer}><Link href="/dashboard/agenda/connecteurs">Mes calendriers ›</Link><Link href="/dashboard/agenda/preferences">Mes horaires ›</Link><Link href="/dashboard/agenda/avance">Fonctions avancées ›</Link></footer>
    {detailDay&&!editor&&!voice&&<DayDialog title={label(detailDay)} onClose={()=>setDetailDay(null)}>
      <div className={ux.detailMeta}><p>{detailView?detailItems.length+' événement'+(detailItems.length!==1?'s':''):'Chargement…'} · {allSelected?'Tous les agendas':selectedCount+' sélectionné(s)'}</p><button className={ux.textButton} disabled={!editorData} onClick={()=>openNew(detailDay)}>＋ Ajouter</button></div>
      {renderOccupation(detailStats,detailPartial,'Occupation de la journée',detailCovered)}
      {detailPartial&&<p className={ux.estimateNote}>{exact.loading?'Vérification de la journée…':!detailCovered?'Cette journée n’est pas entièrement couverte par les données synchronisées.':'Estimation basée sur les données reçues. Les créneaux libres ne sont pas confirmés.'}</p>}
      {exact.error&&<p role="alert" className={ux.estimateNote}>{exact.error}</p>}
      {renderWarnings(syncWarningsFor(exactData),!!exact.error||exactData?.iphoneSyncSeverity==='error')}
      {!!detailItems.filter(e=>isExtendedEvent(e,zone)).length&&<div className={ux.extendedGroup}><h3>Journées et longues durées · hors occupation</h3>{detailItems.filter(e=>isExtendedEvent(e,zone)).map(e=>renderEvent(e,detailDay))}</div>}
      <div className={ux.timeline}>{detailItems.filter(e=>!isExtendedEvent(e,zone)).map(e=>renderEvent(e,detailDay))}</div>
      {!detailItems.length&&detailView&&<div className={ux.empty}>{detailPartial?'Aucun événement connu dans les agendas affichés.':'Aucun rendez-vous dans les agendas affichés.'}</div>}
    </DayDialog>}
    {voice==='realtime'&&<AgendaRealtimeVoice ask={askAgenda} onClose={()=>setVoice(false)} onFallback={()=>setVoice('fallback')} onPlan={s=>{if(editorData)plan(s);}} canPlan={!!editorData} zone={zone}/>}
    {voice==='fallback'&&<AgendaVoice ask={askAgenda} onClose={()=>setVoice(false)} onPlan={s=>{if(editorData)plan(s);}} canPlan={!!editorData} zone={zone}/>}
    {editor&&editorData&&<div role="dialog" aria-modal="true" aria-label="Rendez-vous" className={styles.overlay}><div className={styles.sheet}><EventEditor key={editor.event?.id||editor.seed?.start||'new'} event={editor.event} seed={editor.seed} calendars={calendars} defaultCalendar={editorData.preferences.defaultCalendar} zone={zone} onClose={()=>setEditor(null)} onSaved={()=>{setEditor(null);setAnswer(null);reload();}}/></div></div>}
  </main>;
}


