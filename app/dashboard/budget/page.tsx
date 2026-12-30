'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { getAuthHeaders } from '@/lib/auth/clientSession';
import type { DailyReport } from '@/lib/budget/daily';
import css from './budget.module.css';

type Report=DailyReport&{from:string;to:string;extended:boolean};
const palette:Record<string,string>={english:'#a99bff',agenda:'#65dbb9',assistant:'#80baff',memoire:'#c996ec',emails:'#f4bd78',courrier:'#f197ad',reunions:'#91d5f4',depenses:'#efde8a',taches:'#82c7a6',unknown:'#8f9bae',other:'#c5a5a9'};
const dollars=(n:number)=>new Intl.NumberFormat('fr-FR',{style:'currency',currency:'USD',minimumFractionDigits:2,maximumFractionDigits:4}).format(n);
const short=(day:string)=>new Intl.DateTimeFormat('fr-FR',{day:'numeric',month:'short',timeZone:'UTC'}).format(new Date(day+'T12:00Z'));
export default function BudgetPage(){
  const router=useRouter();
  const [range,setRange]=useState(30),[data,setData]=useState<Report|null>(null),[error,setError]=useState(''),[selected,setSelected]=useState('');
  const [refresh,setRefresh]=useState(0);
  useEffect(()=>{
    const abort=new AbortController();
    async function run(){
      try{
        const res=await fetch('/api/budget?days='+range,{headers:await getAuthHeaders(false),cache:'no-store',signal:abort.signal});
        const json=await res.json();
        if(!res.ok)throw new Error(json.error||'Chargement impossible.');
        if(!abort.signal.aborted){setData(json);setError('');setSelected('');}
      }catch(e){if(!abort.signal.aborted)setError(e instanceof Error?e.message:'Chargement impossible.');}
    }void run();return()=>abort.abort();
  },[range,refresh]);
  const active=data?.days.find(d=>d.date===selected);
  const values=active?active.modules:data?.modules;
  const modules=Object.entries(values||{}).sort((a,b)=>Math.abs(b[1].total)-Math.abs(a[1].total));
  const max=Math.max(0.000001,...(data?.days.map(x=>Math.abs(x.total.total))||[]));
  function change(n:number){setRange(n);setData(null);setError('');}
  return <main className={css.page}>
    <header className={css.header}><button onClick={()=>router.push('/dashboard/settings')}>‹ Paramètres</button><button onClick={()=>{setData(null);setError('');setRefresh(n=>n+1)}}>Actualiser</button></header>
    <h1>Budget IA</h1><p className={css.muted}>Dépenses enregistrées · tous les modules</p>
    <div className={css.filters}>{[7,30,90].map(n=><button key={n} aria-pressed={range===n} onClick={()=>change(n)}>{n} jours</button>)}</div>
    {error?<p role="alert" className={css.notice}>{error}</p>:!data?<p role="status">Chargement du budget…</p>:<>
      <section className={css.hero}><span>Consommation sur {range} jours</span><strong>{dollars(data.total.total)}</strong><small>{short(data.from)} – {short(data.to)} · heure de Paris</small><div className={css.kpis}><div>Aujourd’hui <b>{dollars(data.days[data.days.length-1]?.total.total||0)}</b></div><div>Hier <b>{dollars(data.days[data.days.length-2]?.total.total||0)}</b></div></div><div className={css.kpis}><div>Mesuré <b>{dollars(data.total.measured)}</b></div><div>Estimé / historique <b>{dollars(data.total.estimated)}</b></div></div></section>
      <section className={css.panel}><h2>Par journée</h2><p className={css.muted}>Sélectionne un jour pour afficher le détail.</p><div className={css.chart} aria-label="Coûts journaliers">
        {data.days.map(d=><button key={d.date} aria-label={short(d.date)+' : '+dollars(d.total.total)} aria-pressed={selected===d.date} title={short(d.date)+' · '+dollars(d.total.total)} onClick={()=>setSelected(selected===d.date?'':d.date)}><span className={css.track}><span style={{height:Math.max(d.total.total!==0?4:1,Math.abs(d.total.total)/max*100)+'%'}} className={d.total.total<0?css.credit:css.bar}/></span></button>)}</div><div className={css.axis}><span>{short(data.from)}</span><span>{short(data.to)}</span></div>
        <div className={css.daily}>{[...data.days].reverse().map(d=><button key={d.date} aria-pressed={selected===d.date} onClick={()=>setSelected(selected===d.date?'':d.date)}><span>{short(d.date)}</span><b>{dollars(d.total.total)}</b><span>›</span></button>)}</div></section>
      <section className={css.panel}><div className={css.heading}><h2>{active?'Détail du '+short(active.date):'Par module'}</h2>{active&&<button onClick={()=>setSelected('')}>Toute la période</button>}</div>
        {active&&<strong className={css.dayTotal}>{dollars(active.total.total)}</strong>}
        {modules.length===0?<p className={css.muted}>Aucune dépense enregistrée.</p>:modules.map(([id,m])=><div key={id} className={css.module}><span className={css.dot} style={{background:palette[id]||palette.other}}/><div><b>{data.labels[id]||id}</b><small>{m.calls} écritures{m.zero>0?' · '+m.zero+' à 0 $':''}</small></div><strong>{dollars(m.total)}</strong></div>)}
      </section>
      <p className={css.notice}>Montants du journal H+, en USD, pas une facture fournisseur. Les estimations historiques et les régularisations sont conservées ; les réservations actives ne sont pas incluses. Les anciennes écritures sans module restent « Non attribué ». Les appels non journalisés, sans prix ou les abonnements fixes ne permettent pas un total exhaustif.{!data.extended?' La migration de suivi détaillé n’est pas disponible sur ce compte.':''}</p>
      <button className={css.link} onClick={()=>router.push('/dashboard/english/budget')}>Ouvrir le budget détaillé English Coach ›</button>
    </>}
  </main>;
}
