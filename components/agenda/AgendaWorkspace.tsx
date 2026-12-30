'use client';
import {useCallback,useEffect,useMemo,useRef,useState,type CSSProperties,type FormEvent} from 'react';
import Link from 'next/link';
import {useAuthStore} from '@/store/authStore';
import {addDay,clock,dateLabel,localDay,overlaps,rangeForDay,wallTime,type WorkingHours,type WorkspaceEvent,type WorkspaceData} from '@/lib/calendar/workspace/model';
import {isExtendedEvent,occupationForDay,occupationForPeriod} from '@/lib/calendar/workspace/occupation';
import EventEditor,{type Seed} from './EventEditor';
import AgendaVoice,{type AgendaAnswer} from './AgendaVoice';
import {readWorkspace,workspaceRequest} from './workspaceClient';
import styles from './Workspace.module.css';
import ux from './AgendaExperience.module.css';

type Mode='day'|'week'|'month';
const initialZone='Europe/Paris';
const color=(p:string)=>p==='microsoft'?'#A7BDEB':p==='google'?'#E8CF9A':p==='hplus'||p==='iphone'?'#A8D9D0':'#CDBDEC';
function startWeek(day:string){const w=new Date(day+'T12:00Z').getUTCDay();return addDay(day,-((w+6)%7));}
const label=(d:string)=>new Intl.DateTimeFormat('fr-FR',{weekday:'long',day:'numeric',month:'long',timeZone:'UTC'}).format(new Date(d+'T12:00Z'));
const shortDay=(d:string)=>new Intl.DateTimeFormat('fr-FR',{day:'numeric',month:'short',timeZone:'UTC'}).format(new Date(d+'T12:00Z'));
const monthLabel=(d:string)=>new Intl.DateTimeFormat('fr-FR',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(d+'T12:00Z'));
function duration(n:number){const m=Math.round(n);return Math.floor(m/60)+' h'+(m%60?' '+String(m%60).padStart(2,'0'):'');}
export default function AgendaWorkspace(){
  const uid=useAuthStore(s=>s.user?.id);
  const [zone,setZone]=useState(initialZone),[day,setDay]=useState(()=>localDay(new Date(),initialZone)),[mode,setMode]=useState<Mode>('day');
  const [loaded,setLoaded]=useState<{key:string;view:WorkspaceData;hours:WorkingHours|null}|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState('');
  const [editor,setEditor]=useState<{event?:WorkspaceEvent;seed?:Seed}|null>(null);
  const [prompt,setPrompt]=useState(''),[answer,setAnswer]=useState<AgendaAnswer|null>(null),[asking,setAsking]=useState(false),[askError,setAskError]=useState(''),[voice,setVoice]=useState(false);
  const seq=useRef(0),askSeq=useRef(0),requesting=useRef(false);
  const today=localDay(new Date(),zone);
  const first=mode==='month'?startWeek(day.slice(0,7)+'-01'):startWeek(day);
  const days=useMemo(()=>Array.from({length:mode==='month'?42:7},(_,i)=>addDay(first,i)),[first,mode]);
  const rangeStart=mode==='day'?day:first;
  const rangeLength=mode==='day'?1:days.length;
  const range=useMemo(()=>rangeForDay(rangeStart,zone,rangeLength),[rangeStart,zone,rangeLength]);
  const key=uid+'|'+range.start+'|'+range.end;
  const data=loaded?.key===key?loaded.view:null;
  const hours=loaded?.key===key?loaded.hours:null;
  const load=useCallback(async()=>{
    if(!uid)return;
    const ticket=++seq.current;setLoading(true);setError('');
    try{
      const [view,prefs]=await Promise.all([readWorkspace(range),workspaceRequest('/api/calendar/preferences').catch(()=>null)]);
      if(seq.current!==ticket)return;
      if(view.timezone!==zone){setZone(view.timezone);return;}
      setLoaded({key,view,hours:prefs?.preferences||null});
    }catch(e){if(seq.current===ticket){setLoaded(null);setError(e instanceof Error?e.message:'Agenda indisponible.');}}
    finally{if(seq.current===ticket)setLoading(false);}
  },[uid,range,zone,key]);
  useEffect(()=>{setLoaded(null);setAnswer(null);setEditor(null);setVoice(false);askSeq.current++;requesting.current=false;setAsking(false);},[uid]);
  useEffect(()=>{void load();const focus=()=>{if(document.visibilityState==='visible')void load();};const t=window.setInterval(focus,120000);window.addEventListener('focus',focus);document.addEventListener('visibilitychange',focus);return()=>{seq.current++;clearInterval(t);window.removeEventListener('focus',focus);document.removeEventListener('visibilitychange',focus);};},[load]);
  const visible=(data?.events||[]).filter(e=>!data?.preferences.hidden.includes(e.calendarKey)).sort((a,b)=>Date.parse(a.start)-Date.parse(b.start)||Date.parse(a.end)-Date.parse(b.end));
  const eventsFor=(d:string)=>{const r=rangeForDay(d,zone);return visible.filter(e=>overlaps(e.start,e.end,r.start,r.end));};
  const items=mode==='week'?visible:eventsFor(day);
  const grouped=mode==='week'?days.map(d=>({d,events:eventsFor(d)})):[{d:day,events:items}];
  const relevantDays=mode==='week'?days:[day];
  const stats=data&&hours?occupationForPeriod(relevantDays,zone,hours,data.events,data.preferences.ignoredForAvailability):null;
  const verified=!!data&&!loading&&!error&&!data.warnings.length;
  const percent=verified&&stats&&stats.workingMinutes>0?Math.round(stats.bookedMinutes/stats.workingMinutes*100):null;
  const sources=data?.calendars.filter(c=>c.provider!=='hplus')||[];
  const eligibleSources=data&&sources.length>0;
  function move(delta:number){if(mode==='month'){const d=new Date(day.slice(0,7)+'-01T12:00Z');d.setUTCMonth(d.getUTCMonth()+delta);setDay(d.toISOString().slice(0,10));}else setDay(addDay(day,delta*(mode==='week'?7:1)));}
  function openNew(d=day){const s=wallTime(d,'09:00',zone),start=d===today&&Date.parse(s)<Date.now()?new Date(Math.ceil(Date.now()/1800000)*1800000).toISOString():s;setEditor({seed:{start,end:new Date(Date.parse(start)+1800000).toISOString()}});}
  const askAgenda=useCallback(async(value:string):Promise<AgendaAnswer>=>{return workspaceRequest('/api/calendar/workspace/ask','POST',{prompt:value});},[]);
  async function ask(value=prompt){if(!value.trim()||requesting.current)return;const current=++askSeq.current;requesting.current=true;setPrompt(value);setAsking(true);setAskError('');setAnswer(null);try{const a=await askAgenda(value);if(askSeq.current===current)setAnswer(a);}catch(e){if(askSeq.current===current)setAskError(e instanceof Error?e.message:'Assistant indisponible.');}finally{if(askSeq.current===current){requesting.current=false;setAsking(false);}}}
  const calendarColor=(key:string,provider:string)=>data?.calendars.find(c=>c.key===key)?.color||color(provider);
  const renderEvent=(e:WorkspaceEvent,d:string)=>{
    const extended=isExtendedEvent(e,zone),startDay=localDay(e.start,zone),endDay=localDay(e.end,zone);
    const dateRange=shortDay(startDay)+(startDay===endDay?'':' – '+shortDay(endDay));
    return <button key={e.id+'-'+d} className={ux.event} data-extended={extended} onClick={()=>setEditor({event:e})} style={{'--event-accent':calendarColor(e.calendarKey,e.provider)} as CSSProperties}>
      <span className={ux.eventTime}>{extended?(e.allDay?'Journée':'Longue durée'):startDay<d?'Depuis':clock(e.start,zone)}<small>{extended?(e.allDay?'entière':dateRange):endDay>d?'→ '+shortDay(endDay):clock(e.end,zone)}</small></span>
      <span className={ux.eventBody}><strong>{e.title}</strong><small><i className={ux.eventCalendarDot} aria-hidden="true"/>{data?.calendars.find(c=>c.key===e.calendarKey)?.label||e.provider}{e.location?' · '+e.location:''}{!e.editable?' · Lecture seule':''}</small></span><span className={ux.chevron} aria-hidden="true">›</span>
    </button>;
  };
  const plan=(s:Seed)=>{setVoice(false);setEditor({seed:s});};
  return <main className={styles.shell+' '+ux.shell}>
    <header className={ux.header}><div><p className={ux.kicker}>{monthLabel(day)}</p><h1>Agenda</h1></div><div className={ux.headerActions}><Link className={ux.roundButton} href="/dashboard/agenda/connecteurs" aria-label="Paramétrer mes calendriers">⚙</Link><button className={ux.add} onClick={()=>openNew()} disabled={!data}>＋ <span>RDV</span></button></div></header>
    <div className={ux.calendarGrid}>
      <section className={ux.calendarPanel} aria-label="Calendrier">
        <div className={ux.tabs}>{([['day','Jour'],['week','Semaine'],['month','Mois']] as const).map(([m,t])=><button key={m} aria-pressed={mode===m} onClick={()=>setMode(m)}>{t}</button>)}</div>
        <div className={ux.dateHead}><div><h2>{mode==='month'?monthLabel(day):mode==='week'?shortDay(first)+' – '+shortDay(days[6]):label(day)}</h2>{day===today&&mode==='day'&&<small>Aujourd’hui</small>}</div><div className={ux.dateNav}><button className={ux.todayButton} onClick={()=>setDay(today)}>Aujourd’hui</button><button className={ux.nav} onClick={()=>move(-1)} aria-label="Précédent">‹</button><button className={ux.nav} onClick={()=>move(1)} aria-label="Suivant">›</button></div></div>
        <div className={ux.weekLabels}>{['Lun','Mar','Mer','Jeu','Ven','Sam','Dim'].map(t=><span key={t}>{t}</span>)}</div>
        <div className={ux.days} data-mode={mode}>{days.map(d=>{
          const events=mode==='day'&&d!==day?[]:eventsFor(d);
          const daily=verified&&hours&&data&&(mode!=='day'||d===day)?occupationForDay(d,zone,hours,data.events,data.preferences.ignoredForAvailability):null;
          const filling=daily&&daily.workingMinutes>0?daily.bookedMinutes/daily.workingMinutes:null;
          return <button key={d} data-ghost={mode==='month'&&!d.startsWith(day.slice(0,7))} data-today={d===today} aria-current={day===d?'date':undefined} onClick={()=>setDay(d)} aria-label={label(d)+(filling!==null?', '+Math.round(filling*100)+' % d’occupation':'')}><strong>{Number(d.slice(8))}</strong><span className={ux.dayMarker} data-known={filling!==null}>{filling!==null&&<span className={ux.dayFill} style={{width:Math.min(100,filling*100)+'%'}}/>}</span><span className={ux.dayColors} aria-hidden="true">{[...new Map(events.map(e=>[e.calendarKey,calendarColor(e.calendarKey,e.provider)])).values()].slice(0,5).map((accent,i)=><i key={i} style={{background:accent}}/>)}</span></button>;
        })}</div>
        <div className={ux.connection}><div className={ux.connectionText}><span data-state={verified&&eligibleSources?'ok':loading?'loading':'warning'} className={ux.statusDot}/><span>{loading?'Vérification…':error?'Agenda indisponible':data?.warnings.length?'Connexion à vérifier':eligibleSources?'Actualisé à '+clock(data!.checkedAt,zone):'Aucun agenda externe'}</span></div><button onClick={()=>void load()} disabled={loading} aria-label="Actualiser les calendriers">↻ <span>Actualiser</span></button></div>
      </section>
      <section aria-label="Indicateur d’occupation" className={ux.statsPanel}>
        <div className={ux.statsHead}><div><h2>Occupation {mode==='week'?'de la semaine':'du jour'}</h2><p>Rendez-vous horaires · temps de travail</p></div><strong className={ux.statPercent}>{percent===null?'—':percent+'%'}</strong></div>
        <div className={ux.progressTrack} role="img" aria-label={percent===null?'Occupation non confirmée':percent+' % du temps de travail réservé'}><span style={{width:(percent??0)+'%'}}/></div>
        <div className={ux.statDetail}><div><i className={ux.filledLegend}/><span>Réservé</span><strong>{verified&&stats?duration(stats.bookedMinutes):'—'}</strong></div><div><i className={ux.emptyLegend}/><span>Non réservé</span><strong>{verified&&stats?duration(stats.unbookedMinutes):'—'}</strong></div></div>
        <p className={ux.statsNote}>{!verified?'Calcul à confirmer : sources non vérifiées sur toute la période.':!stats?'Horaires indisponibles.':stats.workingMinutes===0?'Aucun horaire de travail prévu.':'Hors journées entières, événements de 24 h ou plus et pauses. Les créneaux restent soumis aux conflits et aux marges.'}</p>
      </section>
    </div>
    {error&&<div role="alert" className={styles.error}>{error}</div>}
    {!!data?.warnings.length&&<details className={ux.warning}><summary>Disponibilités non confirmées · {data.warnings.length} alerte{data.warnings.length>1?'s':''}</summary>{data.warnings.map((w,i)=><p key={i}>{w}</p>)}<Link href="/dashboard/agenda/connecteurs">Vérifier mes connexions ›</Link></details>}
    <section className={ux.schedule}><div className={ux.scheduleHead}><div><h2>{mode==='week'?'Cette semaine':day===today?'Aujourd’hui':label(day)}</h2><p>{loading?'Consultation…':data?items.length+' rendez-vous':'Agenda à vérifier'}{data?.calendars.some(c=>data.preferences.hidden.includes(c.key))?' · Filtres actifs':''}</p></div><button className={ux.textButton} disabled={!data} onClick={()=>openNew()}>＋ Ajouter</button></div>
      {grouped.map(g=>{
        const extended=g.events.filter(e=>isExtendedEvent(e,zone)),timed=g.events.filter(e=>!isExtendedEvent(e,zone));
        return <div key={g.d} className={ux.eventList}>{mode==='week'&&<div className={ux.groupHead}><h3>{label(g.d)}</h3><span>{g.events.length} RDV</span></div>}
          {!!extended.length&&<div className={ux.extendedGroup}><h3>Journées et longues durées</h3>{extended.map(e=>renderEvent(e,g.d))}</div>}
          {!!timed.length&&<div className={ux.timeline}>{timed.map(e=>renderEvent(e,g.d))}</div>}
          {!g.events.length&&!loading&&!error&&data&&<div className={ux.empty}><span>{data.warnings.length?'Aucun événement dans les sources consultées.':'Aucun rendez-vous dans les calendriers affichés.'}</span><button type="button" onClick={()=>openNew(g.d)}>Planifier un rendez-vous</button></div>}</div>;
      })}
    </section>
    <details className={ux.assistant}>
      <summary><span className={ux.miniOrb} aria-hidden="true">✦</span><span><strong>Assistant agenda</strong><small>Rechercher un rendez-vous ou un créneau</small></span><span className={ux.arrow} aria-hidden="true">⌄</span></summary>
      <div className={ux.assistantContent}><button type="button" className={ux.assistantLaunch} disabled={!uid||asking} onClick={()=>setVoice(true)}>Parler à mon assistant ↗</button>
      <form className={ux.askRow} onSubmit={(e:FormEvent)=>{e.preventDefault();void ask();}}><input aria-label="Question à l’assistant" placeholder="Suis-je libre demain à 14 h ?" value={prompt} onChange={e=>setPrompt(e.target.value)} maxLength={1000}/><button type="submit" disabled={asking||!prompt.trim()} aria-label="Envoyer">{asking?'…':'→'}</button></form>
      {askError&&<div role="alert" className={styles.error}>{askError}</div>}
      {answer&&<div className={ux.answer}><p>{answer.answer}</p>{answer.mode==='simple'&&<small>Interprétation locale (IA indisponible).</small>}{answer.warnings.map((w,i)=><small key={i}>{w}</small>)}{answer.slots.map(s=><button type="button" className={ux.slot} key={s.start} disabled={!data} onClick={()=>plan(s)}>{dateLabel(s.start,zone)} · {clock(s.start,zone)}–{clock(s.end,zone)} <span>Planifier ↗</span></button>)}{answer.events.map(e=>renderEvent(e,localDay(e.start,zone)))}</div>}</div>
    </details>
    <footer className={ux.footer}><Link href="/dashboard/agenda/connecteurs">Mes calendriers ›</Link><Link href="/dashboard/agenda/preferences">Mes horaires ›</Link><Link href="/dashboard/agenda/avance">Fonctions avancées ›</Link></footer>
    {voice&&<AgendaVoice ask={askAgenda} onClose={()=>setVoice(false)} onPlan={s=>{if(data)plan(s);}} canPlan={!!data} zone={zone}/>}
    {editor&&data&&<div role="dialog" aria-modal="true" aria-label="Rendez-vous" className={styles.overlay}><div className={styles.sheet}><EventEditor key={editor.event?.id||editor.seed?.start||'new'} event={editor.event} seed={editor.seed} calendars={data.calendars} defaultCalendar={data.preferences.defaultCalendar} zone={zone} onClose={()=>setEditor(null)} onSaved={()=>{setEditor(null);setAnswer(null);void load();}}/></div></div>}
  </main>;
}
