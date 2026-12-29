'use client';
import { useState,useRef,type FormEvent } from 'react';
import { type WorkspaceEvent,type CalendarChoice,type EventDraft,localDay,clock,wallTime,INTERNAL } from '@/lib/calendar/workspace/model';
import { workspaceRequest } from './workspaceClient';
import styles from './Workspace.module.css';
export type Seed={start?:string;end?:string;title?:string};
export default function EventEditor({event,seed,calendars,defaultCalendar,zone,onClose,onSaved}:{event?:WorkspaceEvent;seed?:Seed;calendars:CalendarChoice[];defaultCalendar:string;zone:string;onClose:()=>void;onSaved:()=>void}){
  const now=new Date(),start=event?.start||seed?.start||new Date(Math.ceil(now.getTime()/1800000)*1800000).toISOString();
  const end=event?.end||seed?.end||new Date(Date.parse(start)+1800000).toISOString();
  const [title,setTitle]=useState(event?.title||seed?.title||'');
  const [day,setDay]=useState(localDay(start,zone)),[time,setTime]=useState(clock(start,zone));
  const [endDay,setEndDay]=useState(localDay(end,zone)),[endTime,setEndTime]=useState(clock(end,zone));
  const [location,setLocation]=useState(event?.location||''),[description,setDescription]=useState(event?.description||'');
  const writable=calendars.filter(c=>c.writable);
  const desired=event?.calendarKey||defaultCalendar;
  const [calendar,setCalendar]=useState(desired);
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[warning,setWarning]=useState<{conflicts:{title:string}[];warnings:string[]}|null>(null),[confirmDelete,setConfirmDelete]=useState(false);
  const rid=useRef<string|null>(null);
  const readOnly=Boolean(event&&!event.editable);
  const changeDate=(v:string)=>{setDay(v);if(endDay===day)setEndDay(v);setWarning(null);};
  async function submit(action:'create'|'update'|'delete',allowConflict=false){
    if(busy||readOnly)return;
    setBusy(true);setError('');
    try{
      if(!rid.current)rid.current=crypto.randomUUID();
      const draft:EventDraft={title,start:wallTime(day,time,zone),end:wallTime(endDay,endTime,zone),location,description,calendarKey:calendar,type:calendar===INTERNAL?'perso':'pro',requestId:rid.current};
      const response=await workspaceRequest('/api/calendar/workspace','POST',{action,draft:action==='delete'?undefined:draft,calendarKey:event?.calendarKey||calendar,id:event?.id,remoteId:event?.remoteId,version:event?.version,allowConflict});
      if(response.requiresConfirmation){setWarning({conflicts:response.conflicts||[],warnings:response.warnings||[]});return;}
      onSaved();
    }catch(e){setError(e instanceof Error?e.message:'Enregistrement impossible.');}finally{setBusy(false);}
  }
  const onSubmit=(e:FormEvent)=>{e.preventDefault();void submit(event?'update':'create');};
  const quickDuration=(mins:number)=>{try{const d=new Date(Date.parse(wallTime(day,time,zone))+mins*60000);setEndDay(localDay(d,zone));setEndTime(clock(d.toISOString(),zone));setWarning(null);}catch{setError('Heure invalide.');}};
  return <div className={styles.form}>
    <div className={styles.row}><h2>{event?'Rendez-vous':'Nouveau rendez-vous'}</h2><button className={styles.icon} onClick={onClose} aria-label="Fermer" disabled={busy}>×</button></div>
    {readOnly&&<div className={styles.warn}>{event?.provider==='iphone'?'Créneau professionnel importé depuis ton iPhone. Modifie le rendez-vous dans son agenda d’origine.':'Événement en lecture seule ici (invitation, série, calendrier partagé ou journée entière). Modifie-le dans son agenda d’origine.'}</div>}
    {error&&<div role="alert" className={styles.error}>{error}</div>}
    <form className={styles.form} onSubmit={onSubmit} onChange={()=>setWarning(null)}>
      <label>Titre<input required maxLength={200} value={title} onChange={e=>setTitle(e.target.value)} placeholder="Ex. Point avec Abdou" disabled={readOnly}/></label>
      <label>Calendrier<select value={calendar} disabled={Boolean(event)||busy} onChange={e=>setCalendar(e.target.value)}>
        {!writable.some(c=>c.key===calendar)&&<option value={calendar}>{calendars.find(c=>c.key===calendar)?.label||'Calendrier indisponible — sélectionne un autre calendrier'}</option>}
        {writable.map(c=><option key={c.key} value={c.key}>{c.label} · {c.provider==='microsoft'?'Outlook':c.provider==='google'?'Google':c.provider==='icloud'?'iCloud':'H+'}</option>)}
      </select></label>
      <div className={styles.two}><label>Date<input type="date" required value={day} onChange={e=>changeDate(e.target.value)} disabled={readOnly}/></label><label>Début<input type="time" required value={time} onChange={e=>setTime(e.target.value)} disabled={readOnly}/></label></div>
      <div className={styles.two}><label>Date de fin<input type="date" required value={endDay} onChange={e=>setEndDay(e.target.value)} disabled={readOnly}/></label><label>Fin<input type="time" required value={endTime} onChange={e=>setEndTime(e.target.value)} disabled={readOnly}/></label></div>
      {!readOnly&&<div className={styles.suggestions}>{[15,30,60,90].map(m=><button type="button" className={styles.button} key={m} onClick={()=>quickDuration(m)}>{m} min</button>)}</div>}
      <details open={Boolean(location||description)}><summary className={styles.small}>Lieu et notes</summary><div className={styles.form} style={{marginTop:10}}><label>Lieu<input value={location} onChange={e=>setLocation(e.target.value)} disabled={readOnly}/></label><label>Notes<textarea value={description} onChange={e=>setDescription(e.target.value)} disabled={readOnly||Boolean(event&&event.provider!=='hplus')}/></label></div></details>
      {!readOnly&&<button className={styles.primary} type="submit" disabled={busy||!writable.some(c=>c.key===calendar)}>{busy?'Vérification…':event?'Enregistrer les modifications':'Créer le rendez-vous'}</button>}
    </form>
    {warning&&<div role="alert" className={styles.warn}><strong>Vérification de disponibilité</strong>{warning.conflicts.map((c,i)=><div key={i}>• {c.title}</div>)}{warning.warnings.map((w,i)=><div key={i}>{w}</div>)}<p>Tu peux modifier le créneau ou confirmer malgré ces alertes.</p><button className={styles.button} disabled={busy} onClick={()=>void submit(event?'update':'create',true)}>Confirmer malgré tout</button></div>}
    {event&&!readOnly&&<>{confirmDelete?<div className={styles.warn}>Supprimer définitivement ce rendez-vous du calendrier source ?<div className={styles.row}><button className={styles.button} onClick={()=>setConfirmDelete(false)}>Annuler</button><button className={styles.button} disabled={busy} onClick={()=>void submit('delete')}>Confirmer la suppression</button></div></div>:<button className={styles.button} style={{color:'#edabb9'}} onClick={()=>setConfirmDelete(true)} disabled={busy}>Supprimer le rendez-vous</button>}</>}
  </div>;
}
