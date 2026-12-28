'use client';
import { useEffect,useState } from 'react';
import { useRouter } from 'next/navigation';
import EventEditor from '@/components/agenda/EventEditor';
import { readWorkspace } from '@/components/agenda/workspaceClient';
import { authorizeNativeCalendar } from '@/components/agenda/nativeCalendar';
import type { WorkspaceData } from '@/lib/calendar/workspace/model';
import styles from '@/components/agenda/Workspace.module.css';
export default function AgendaNewEventPage(){
  const router=useRouter();const [data,setData]=useState<WorkspaceData|null>(null),[error,setError]=useState('');
  useEffect(()=>{let alive=true;readWorkspace().then(d=>{if(alive)setData(d);}).catch(e=>{if(alive)setError(e.message);});return()=>{alive=false;};},[]);
  const close=()=>router.push('/dashboard/agenda');
  return <main className={styles.shell}><div className={styles.panel}>{error?<div className={styles.error}>{error}<button className={styles.button} onClick={close}>Retour</button></div>:data?.native&&!data.native.authorized?<><h2>Calendrier de l’iPhone</h2><p>Autorise H+ à accéder à Calendrier pour créer ton rendez-vous.</p><button className={styles.primary} onClick={async()=>{try{await authorizeNativeCalendar();setData(await readWorkspace());}catch(e){setError(e instanceof Error?e.message:'Autorisation indisponible.');}}}>Autoriser Calendrier</button><button className={styles.button} onClick={close}>Retour</button></>:data?<><EventEditor calendars={data.calendars} defaultCalendar={data.preferences.defaultCalendar} zone={data.timezone} onClose={close} onSaved={close}/>{data.warnings.map(w=><p key={w} className={styles.warn}>{w}</p>)}</>:<p>Chargement des calendriers…</p>}</div></main>;
}
