'use client';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import {clock,dateLabel,type WorkspaceEvent} from '@/lib/calendar/workspace/model';
import styles from './AgendaExperience.module.css';
import {VOICE_SECONDS} from '@/lib/calendar/workspace/voice';
export type AgendaAnswer={answer:string;mode:string;warnings:string[];slots:{start:string;end:string;title:string}[];events:WorkspaceEvent[];informationalEvents?:WorkspaceEvent[]};
type RecognitionResult={isFinal:boolean;0:{transcript:string}};
type Recognition={
  lang:string;interimResults:boolean;continuous:boolean;
  onresult:((event:{resultIndex:number;results:ArrayLike<RecognitionResult>})=>void)|null;
  onerror:((event:{error:string})=>void)|null;onend:(()=>void)|null;
  start:()=>void;stop:()=>void;abort:()=>void;
};
type SpeechWindow=Window & {SpeechRecognition?:new()=>Recognition;webkitSpeechRecognition?:new()=>Recognition};
type Phase='ready'|'listening'|'thinking'|'speaking';
export default function AgendaVoice({ask,onClose,onPlan,zone,canPlan}:{ask:(prompt:string)=>Promise<AgendaAnswer>;onClose:()=>void;onPlan:(s:{start:string;end:string;title:string})=>void;zone:string;canPlan:boolean}){
  const [phase,setPhase]=useState<Phase>('ready'),[draft,setDraft]=useState(''),[question,setQuestion]=useState(''),[answer,setAnswer]=useState<AgendaAnswer|null>(null),[error,setError]=useState(''),[available,setAvailable]=useState(false),[speak,setSpeak]=useState(true);
  const rec=useRef<Recognition|null>(null),live=useRef(false),id=useRef(0),phaseRef=useRef<Phase>('ready'),latest=useRef(''),speechRef=useRef<SpeechSynthesisUtterance|null>(null);
  const deadline=useRef(0);
  const [seconds,setSeconds]=useState(VOICE_SECONDS),[expired,setExpired]=useState(false);
  const closeRef=useRef<HTMLButtonElement>(null);
  const sheetRef=useRef<HTMLElement>(null);
  function stage(p:Phase){phaseRef.current=p;setPhase(p);}
  useEffect(()=>{
    live.current=true;deadline.current=Date.now()+VOICE_SECONDS*1000;const timer=window.setInterval(()=>{const left=Math.max(0,Math.ceil((deadline.current-Date.now())/1000));setSeconds(left);if(left===0){window.clearInterval(timer);live.current=false;id.current++;if(rec.current){rec.current.onresult=null;rec.current.onend=null;rec.current.onerror=null;rec.current.abort();rec.current=null;}if(speechRef.current&&'speechSynthesis' in window)window.speechSynthesis.cancel();speechRef.current=null;setExpired(true);stage('ready');}},250);const w=window as SpeechWindow;setAvailable(!!(w.SpeechRecognition||w.webkitSpeechRecognition));const previous=document.activeElement as HTMLElement|null;closeRef.current?.focus();
    return()=>{window.clearInterval(timer);live.current=false;id.current++;if(rec.current){rec.current.onresult=null;rec.current.onend=null;rec.current.onerror=null;rec.current.abort();rec.current=null;}if(speechRef.current&&'speechSynthesis' in window)window.speechSynthesis.cancel();previous?.focus();};
  },[]);
  useEffect(()=>{const onKey=(e:KeyboardEvent)=>{if(e.key==='Escape')onClose();if(e.key==='Tab'&&sheetRef.current){const el=Array.from(sheetRef.current.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),a[href]'));if(!el.length)return;const first=el[0],last=el[el.length-1];if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}};window.addEventListener('keydown',onKey);return()=>window.removeEventListener('keydown',onKey);},[onClose]);
  function stopSpeech(){if(speechRef.current&&'speechSynthesis' in window)window.speechSynthesis.cancel();speechRef.current=null;if(phaseRef.current==='speaking')stage('ready');}
  async function submit(value:string){
    value=value.trim().slice(0,1000);if(!live.current||Date.now()>=deadline.current||!value||phaseRef.current==='thinking')return;
    if(rec.current){rec.current.onend=null;rec.current.onresult=null;rec.current.onerror=null;rec.current.abort();rec.current=null;}
    stopSpeech();const ticket=++id.current;setQuestion(value);setDraft('');setAnswer(null);setError('');stage('thinking');
    try{
      const a=await ask(value);if(!live.current||Date.now()>=deadline.current||ticket!==id.current)return;setAnswer(a);
      if(speak&&'speechSynthesis' in window){
        const suggestions=a.slots.slice(0,2).map(s=>dateLabel(s.start,zone)+' de '+clock(s.start,zone)+' à '+clock(s.end,zone)).join(', ');
        const u=new SpeechSynthesisUtterance(a.answer+(suggestions?' Par exemple : '+suggestions+'.':''));
        u.lang='fr-FR';const frenchVoice=window.speechSynthesis.getVoices().find(v=>v.lang.toLowerCase().replace('_','-')==='fr-fr');if(frenchVoice)u.voice=frenchVoice;u.rate=1;u.onend=u.onerror=()=>{if(live.current&&ticket===id.current&&speechRef.current===u){speechRef.current=null;stage('ready');}};
        speechRef.current=u;stage('speaking');window.speechSynthesis.speak(u);
      }else stage('ready');
    }catch(e){if(live.current&&ticket===id.current){setError(e instanceof Error?e.message:'Assistant indisponible.');stage('ready');}}
  }
  function listen(){
    if(!live.current||Date.now()>=deadline.current||phaseRef.current==='thinking')return;if(phaseRef.current==='speaking'){stopSpeech();return;}
    if(phaseRef.current==='listening'){rec.current?.stop();return;}
    const w=window as SpeechWindow,Constructor=w.SpeechRecognition||w.webkitSpeechRecognition;
    if(!Constructor){setError('Utilise le clavier ou sa dictée intégrée.');return;}
    setError('');setDraft('');latest.current='';const r=new Constructor();rec.current=r;r.lang='fr-FR';r.interimResults=true;r.continuous=false;
    r.onresult=e=>{if(!live.current||rec.current!==r)return;let value='';for(let i=0;i<e.results.length;i++)value+=e.results[i][0].transcript+' ';latest.current=value.trim();setDraft(latest.current);};
    r.onerror=e=>{if(!live.current||rec.current!==r)return;rec.current=null;latest.current='';setError(e.error==='not-allowed'?'Micro non autorisé. Tu peux toujours écrire.':'Reconnaissance interrompue. Réessaie ou écris ta question.');stage('ready');};
    r.onend=()=>{if(!live.current||rec.current!==r)return;rec.current=null;const value=latest.current;stage('ready');if(!value)setError('Je n’ai rien entendu. Réessaie.');};
    try{stage('listening');r.start();}catch{rec.current=null;stage('ready');setError('Micro indisponible. Utilise la dictée du clavier.');}
  }
  const status=expired?'Conversation terminée':phase==='listening'?'Je t’écoute…':phase==='thinking'?'Je consulte ton agenda…':phase==='speaking'?'Je te réponds…':'À toi de parler';
  return <div className={styles.voiceBackdrop} onClick={onClose}><section ref={sheetRef} role="dialog" aria-modal="true" aria-label="Assistant vocal Agenda" className={styles.voiceSheet} onClick={e=>e.stopPropagation()}>
    <header className={styles.voiceHeader}><div><strong>Assistant Agenda</strong><small>Mode vocal · tour par tour</small></div><button ref={closeRef} type="button" className={styles.close} onClick={onClose} aria-label="Fermer">×</button></header>
    <div className={styles.orbZone}><button type="button" className={styles.orb} data-phase={phase} disabled={expired||phase==='thinking'||(!available&&phase!=='speaking')} onClick={listen} aria-label={phase==='listening'?'Arrêter l’écoute':phase==='speaking'?'Arrêter la lecture':'Activer le micro'}><span>{phase==='listening'||phase==='speaking'?'■':phase==='thinking'?'···':'✦'}</span></button><strong role="status">{status}</strong><small>{expired?'Durée maximale atteinte.':available?'Touche le cercle pour dicter, puis envoie ta question.':'Utilise la dictée du clavier ou écris ta question.'}</small><small>{Math.floor(seconds/60)}:{String(seconds%60).padStart(2,'0')}</small></div>
    {question&&<div className={styles.voiceQuestion}>{question}</div>}
    {answer&&<div className={styles.voiceAnswer}><p>{answer.answer}</p>{answer.warnings.map((w,i)=><small key={i}>{w}</small>)}{answer.slots.map(s=><button type="button" className={styles.slot} key={s.start} disabled={!canPlan} onClick={()=>onPlan(s)}>{dateLabel(s.start,zone)} · {clock(s.start,zone)}–{clock(s.end,zone)} <span>Planifier ↗</span></button>)}{answer.events.map(e=><div key={e.id} className={styles.voiceEvent}>{dateLabel(e.start,zone)} · {clock(e.start,zone)} · {e.title}</div>)}</div>}
    {error&&<p className={styles.voiceError} role="alert">{error}</p>}
    <form className={styles.voiceForm} onSubmit={(e:FormEvent)=>{e.preventDefault();void submit(draft);}}><input aria-label="Ta question" placeholder="Ou écris ta question…" value={draft} maxLength={1000} onChange={e=>setDraft(e.target.value)} disabled={expired||phase==='thinking'||phase==='listening'}/><button type="submit" disabled={expired||!draft.trim()||phase==='thinking'||phase==='listening'}>Envoyer</button></form>
    <label className={styles.voiceOption}><input type="checkbox" checked={speak} onChange={e=>{setSpeak(e.target.checked);if(!e.target.checked)stopSpeech();}}/> Lire la réponse à voix haute</label>
    <p className={styles.voicePrivacy}>La dictée est traitée par ton navigateur ou son service vocal. H+ reçoit la question sous forme de texte. Aucune modification sans validation.</p>
  </section></div>;
}

