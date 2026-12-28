'use client';
import { useCallback,useEffect,useMemo,useRef,useState,type CSSProperties,type FormEvent } from 'react';
import Link from 'next/link';
import { useAuthStore } from '@/store/authStore';
import { addDay,clock,dateLabel,localDay,overlaps,rangeForDay,wallTime,type WorkspaceEvent,type WorkspaceData } from '@/lib/calendar/workspace/model';
import EventEditor,{type Seed} from './EventEditor';
import { readWorkspace,workspaceRequest } from './workspaceClient';
import styles from './Workspace.module.css';
type Mode='day'|'week'|'month';
type Answer={answer:string;mode:string;warnings:string[];slots:{start:string;end:string;title:string}[];events:WorkspaceEvent[]};
const initialZone='Europe/Paris';
const color=(p:string)=>p==='microsoft'?'#A7BDEB':p==='google'?'#E8CF9A':p==='hplus'?'#A8D9D0':'#CDBDEC';
function startWeek(day:string){const w=new Date(day+'T12:00Z').getUTCDay();return addDay(day,-((w+6)%7));}
export default function AgendaWorkspace(){
  const uid=useAuthStore(s=>s.user?.id);
  const [zone,setZone]=useState(initialZone),[day,setDay]=useState(()=>localDay(new Date(),initialZone)),[mode,setMode]=useState<Mode>('day');
  const [data,setData]=useState<WorkspaceData|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState('');
  const [editor,setEditor]=useState<{event?:WorkspaceEvent;seed?:Seed}|null>(null);
  const [prompt,setPrompt]=useState(''),[answer,setAnswer]=useState<Answer|null>(null),[asking,setAsking]=useState(false),[askError,setAskError]=useState('');
  const seq=useRef(0),askSeq=useRef(0);
  const first=mode==='month'?startWeek(day.slice(0,7)+'-01'):startWeek(day);
  const days=useMemo(()=>Array.from({length:mode==='month'?42:7},(_,i)=>addDay(first,i)),[first,mode]);
  const range=useMemo(()=>rangeForDay(first,zone,days.length),[first,zone,days.length]);
  const load=useCallback(async()=>{if(!uid)return;const ticket=++seq.current;setLoading(true);setError('');try{const view=await readWorkspace(range);if(seq.current!==ticket)return;setData(view);if(view.timezone!==zone)setZone(view.timezone);}catch(e){if(seq.current===ticket){setData(null);setError(e instanceof Error?e.message:'Agenda indisponible.');}}finally{if(seq.current===ticket)setLoading(false);}},[uid,range,zone]);
  useEffect(()=>{setData(null);setAnswer(null);setEditor(null);askSeq.current++;setAsking(false);},[uid]);
  useEffect(()=>{void load();const focus=()=>{if(document.visibilityState==='visible')void load();};const t=window.setInterval(focus,120000);window.addEventListener('focus',focus);document.addEventListener('visibilitychange',focus);return ()=>{seq.current++;clearInterval(t);window.removeEventListener('focus',focus);document.removeEventListener('visibilitychange',focus);};},[load]);
  const visible=(data?.events||[]).filter(e=>!data?.preferences.hidden.includes(e.calendarKey));
  const items=mode==='week'?visible:visible.filter(e=>{const r=rangeForDay(day,zone);return overlaps(e.start,e.end,r.start,r.end);});
  const grouped=mode==='week'?days.map(d=>({d,events:items.filter(e=>{const r=rangeForDay(d,zone);return overlaps(e.start,e.end,r.start,r.end);})})): [{d:day,events:items}];
  const label=(d:string)=>new Intl.DateTimeFormat('fr-FR',{weekday:'long',day:'numeric',month:'long',timeZone:'UTC'}).format(new Date(d+'T12:00Z'));
  function move(delta:number){if(mode==='month'){const d=new Date(day.slice(0,7)+'-01T12:00Z');d.setUTCMonth(d.getUTCMonth()+delta);setDay(d.toISOString().slice(0,10));}else setDay(addDay(day,delta*(mode==='week'?7:1)));}
  function openNew(){const s=wallTime(day,'09:00',zone),start=day===localDay(new Date(),zone)&&Date.parse(s)<Date.now()?new Date(Math.ceil(Date.now()/1800000)*1800000).toISOString():s;setEditor({seed:{start,end:new Date(Date.parse(start)+1800000).toISOString()}});}
  async function ask(value=prompt){if(!value.trim()||asking)return;const current=++askSeq.current;setPrompt(value);setAsking(true);setAskError('');setAnswer(null);try{const a=await workspaceRequest('/api/calendar/workspace/ask','POST',{prompt:value});if(askSeq.current===current)setAnswer(a);}catch(e){if(askSeq.current===current)setAskError(e instanceof Error?e.message:'Assistant indisponible.');}finally{if(askSeq.current===current)setAsking(false);}}
  const renderEvent=(e:WorkspaceEvent,d:string)=><button key={e.id+'-'+d} className={styles.event} onClick={()=>setEditor({event:e})} style={{'--event-accent':color(e.provider)} as CSSProperties}>
    <span className={styles.eventTime}>{e.allDay?'Journée':clock(e.start,zone)}<small>{e.allDay?'entière':clock(e.end,zone)}</small></span><span className={styles.eventBody}><strong>{e.title}</strong><small>{data?.calendars.find(c=>c.key===e.calendarKey)?.label||e.provider}{e.location?' · '+e.location:''}{!e.editable?' · Lecture seule':''}</small></span>
  </button>;
  return <main className={styles.shell}>
    <header className={styles.top}><div><h1>Agenda</h1><p>{loading?'Actualisation…':data?data.warnings.length?'Synchronisation partielle':'Calendriers actualisés à '+clock(data.checkedAt,zone):'Connecte tes calendriers'}</p></div><div className={styles.actions}><Link className={styles.icon} href="/dashboard/agenda/connecteurs" aria-label="Paramètres agenda">⚙</Link><button className={styles.primary} onClick={openNew} disabled={!data}>＋ RDV</button></div></header>
    <div className={styles.tabs}>{([['day','Jour'],['week','Semaine'],['month','Mois']] as const).map(([m,t])=><button key={m} className={styles.tab} aria-pressed={mode===m} onClick={()=>setMode(m)}>{t}</button>)}</div>
    <section className={styles.dates}><div className={styles.dateHead}><button className={styles.icon} onClick={()=>move(-1)} aria-label="Précédent">‹</button><h2>{mode==='month'?new Intl.DateTimeFormat('fr-FR',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(day+'T12:00Z')):label(day)}</h2><button className={styles.icon} onClick={()=>move(1)} aria-label="Suivant">›</button></div><div className={styles.days}>{days.map((d,i)=><button key={d} className={styles.day+' '+(mode==='month'&&!d.startsWith(day.slice(0,7))?styles.ghost:'')} aria-current={day===d?'date':undefined} onClick={()=>setDay(d)} aria-label={label(d)}>{i<7&&<small>{['Lun','Mar','Mer','Jeu','Ven','Sam','Dim'][i]}</small>}{Number(d.slice(8))}<span className={visible.some(e=>{const r=rangeForDay(d,zone);return overlaps(e.start,e.end,r.start,r.end);})?styles.dot:''}/></button>)}</div><div className={styles.row} style={{marginTop:9}}><button className={styles.button} onClick={()=>setDay(localDay(new Date(),zone))}>Aujourd’hui</button><button className={styles.button} onClick={()=>void load()} disabled={loading}>↻ Actualiser</button></div></section>
    {error&&<div role="alert" className={styles.error}>{error}</div>}
    {data?.warnings.length? <div className={styles.warn}>{data.warnings.map((w,i)=><div key={i}>{w}</div>)}</div>:null}
    {data&&!data.calendars.some(c=>c.provider==='microsoft'||c.provider==='google')&&<div className={styles.panel}><strong>Ton calendrier iPhone</strong><p>Connecte Outlook pour retrouver et modifier tes rendez-vous du téléphone.</p><Link className={styles.button} href="/dashboard/agenda/connecteurs">Connecter un calendrier</Link></div>}
    <section className={styles.assistant}><div className={styles.row}><strong style={{color:'#A8D9D0'}}>✧ Assistant Agenda</strong></div><form className={styles.askRow} onSubmit={(e:FormEvent)=>{e.preventDefault();void ask();}}><input className={styles.input} placeholder="Suis-je libre demain à 14h ?" value={prompt} onChange={e=>setPrompt(e.target.value)} maxLength={1000}/><button className={styles.primary} disabled={asking||!prompt.trim()} type="submit">{asking?'…':'→'}</button></form><div className={styles.suggestions}>{['Mes rendez-vous demain','Un créneau libre demain après-midi','Mes rendez-vous cette semaine'].map(t=><button key={t} className={styles.button} disabled={asking} onClick={()=>void ask(t)}>{t}</button>)}</div><p className={styles.small}>Tu peux aussi dicter ta demande avec le micro du clavier iPhone.</p>{askError&&<div className={styles.error}>{askError}</div>}{answer&&<div className={styles.answer}><span>{answer.answer}</span>{answer.mode==='simple'&&<small className={styles.small}>Interprétation locale (IA indisponible).</small>}{answer.warnings.map((w,i)=><small key={i} style={{color:'#E8CF9A'}}>{w}</small>)}{answer.slots.map(s=><button className={styles.free} key={s.start} disabled={!data} onClick={()=>setEditor({seed:s})}>{dateLabel(s.start,zone)} · {clock(s.start,zone)} – {clock(s.end,zone)} · Planifier</button>)}{answer.events.map(e=>renderEvent(e,localDay(e.start,zone)))}</div>}</section>
    <div className={styles.summary}><div><strong>{loading?'Consultation…':items.length+' rendez-vous'}</strong><small>{mode==='week'?'Cette semaine':label(day)}{data?.preferences.hidden.length?' · Filtres actifs':''}</small></div><button className={styles.button} disabled={!data} onClick={openNew}>＋ Ajouter</button></div>
    {grouped.map(g=><section key={g.d} className={styles.eventList}><div className={styles.sectionHead}><h2>{label(g.d)}</h2><span className={styles.small}>{g.events.length} RDV</span></div>{g.events.map(e=>renderEvent(e,g.d))}{!g.events.length&&!loading&&!error&&<div className={styles.empty}>{data?.warnings.length?'Aucun événement dans les sources consultées.':'Aucun rendez-vous dans les calendriers affichés.'}<button className={styles.button} onClick={()=>setEditor({seed:{start:wallTime(g.d,'09:00',zone),end:wallTime(g.d,'09:30',zone)}})} disabled={!data}>Planifier</button></div>}</section>)}

    <Link className={styles.link} href="/dashboard/agenda/avance">Fonctions avancées · Planification, propositions et préférences</Link>
    {editor&&data&&<div role="dialog" aria-modal="true" aria-label="Rendez-vous" className={styles.overlay}><div className={styles.sheet}><EventEditor key={editor.event?.id||editor.seed?.start||'new'} event={editor.event} seed={editor.seed} calendars={data.calendars} defaultCalendar={data.preferences.defaultCalendar} zone={zone} onClose={()=>setEditor(null)} onSaved={()=>{setEditor(null);setAnswer(null);void load();}}/></div></div>}
  </main>;
}
