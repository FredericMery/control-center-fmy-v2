'use client';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '@/store/authStore';
import { isBudgetOwner } from '@/lib/budget/access';
import type { OfficialCosts } from '@/lib/budget/openaiCosts';
import { getAuthHeaders } from '@/lib/auth/clientSession';
import type { Amount, DailyReport } from '@/lib/budget/daily';
import css from './budget.module.css';

type Report=DailyReport&{from:string;to:string;extended:boolean};
const palette:Record<string,string>={english:'#a99bff',agenda:'#65dbb9',assistant:'#80baff',memoire:'#c996ec',emails:'#f4bd78',courrier:'#f197ad',reunions:'#91d5f4',depenses:'#efde8a',taches:'#82c7a6',unknown:'#8f9bae',other:'#c5a5a9'};
const dollars=(n:number)=>new Intl.NumberFormat('fr-FR',{style:'currency',currency:'USD',minimumFractionDigits:2,maximumFractionDigits:4}).format(n);
const short=(day:string)=>new Intl.DateTimeFormat('fr-FR',{day:'numeric',month:'short',timeZone:'UTC'}).format(new Date(day+'T12:00Z'));
const long=(day:string)=>new Intl.DateTimeFormat('fr-FR',{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(day+'T12:00Z'));
const calculated=(a:Amount)=>a.measured+a.estimated;
function Breakdown({amount:a}:{amount:Amount}){
  return <div className={css.breakdown}><div><span>Mesuré sur usage</span><b>{dollars(a.measured)}</b></div><div><span>Estimations détaillées</span><b>{dollars(a.estimated)}</b></div><div className={css.warning}><span>Historique non vérifié</span><b>{dollars(a.historical)}</b></div><div className={css.warning}><span>Provisions / régularisations</span><b>{dollars(a.provisional)}</b></div><div><span>Total brut enregistré</span><b>{dollars(a.raw)}</b></div></div>;
}
export default function BudgetPage(){
  const router=useRouter(),user=useAuthStore(s=>s.user),loading=useAuthStore(s=>s.loading);
  useEffect(()=>{if(!loading&&!isBudgetOwner(user?.id))router.replace('/dashboard');},[loading,user?.id,router]);
  if(loading||!isBudgetOwner(user?.id))return null;
  return <PrivateBudgetPage key={user!.id}/>;
}
function PrivateBudgetPage(){
  const router=useRouter();
  const [official,setOfficial]=useState<OfficialCosts|{status:'loading'|'not_configured'|'unavailable'}>({status:'loading'});
  const [range,setRange]=useState(30),[data,setData]=useState<Report|null>(null),[error,setError]=useState(''),[selected,setSelected]=useState('');
  const [refresh,setRefresh]=useState(0),modal=useRef<HTMLDialogElement>(null);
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
  useEffect(()=>{
    const abort=new AbortController();
    async function run(){
      try {
        const res=await fetch('/api/budget/openai?days='+range,{headers:await getAuthHeaders(false),cache:'no-store',signal:abort.signal});
        const json=await res.json();
        if(!abort.signal.aborted)setOfficial(res.ok&&(json.status==='connected'||json.status==='not_configured')?json:{status:'unavailable'});
      }catch{if(!abort.signal.aborted)setOfficial({status:'unavailable'});}
    }void run();return()=>abort.abort();
  },[range,refresh]);
  const active=data?.days.find(d=>d.date===selected);
  useEffect(()=>{
    const dialog=modal.current;
    if(!dialog)return;
    if(active&&!dialog.open)dialog.showModal();
    if(!active&&dialog.open)dialog.close();
    if(active){const old=document.body.style.overflow;document.body.style.overflow='hidden';return()=>{document.body.style.overflow=old;};}
  },[active]);
  const modules=Object.entries(data?.modules||{}).sort((a,b)=>Math.abs(b[1].raw)-Math.abs(a[1].raw));
  const max=Math.max(0.000001,...(data?.days.map(x=>Math.abs(x.total.raw))||[]));
  function change(n:number){setRange(n);setOfficial({status:'loading'});setSelected('');setData(null);setError('');}
  const close=()=>{modal.current?.close();setSelected('');};
  function renderModules(values:Record<string,Amount>){
    return Object.entries(values).sort((a,b)=>Math.abs(b[1].raw)-Math.abs(a[1].raw)).map(([id,m])=><div key={id} className={css.module}><span className={css.dot} style={{background:palette[id]||palette.other}}/><div><b>{data?.labels[id]||id}</b><small>{m.calls} écritures{m.historical!==0?' · historique '+dollars(m.historical):''}{m.provisional!==0?' · provision '+dollars(m.provisional):''}</small></div><strong>{dollars(calculated(m))}</strong></div>);
  }
  return <main className={css.page}>
    <header className={css.header}><button onClick={()=>router.push('/dashboard')}>‹ Accueil</button><button onClick={()=>{setSelected('');setData(null);setError('');setOfficial({status:'loading'});setRefresh(n=>n+1)}}>Actualiser</button></header>
    <h1>Budget IA</h1><p className={css.muted}>Suivi des coûts enregistrés · USD ($)</p>
    <div className={css.filters}>{[7,30,90].map(n=><button key={n} aria-pressed={range===n} onClick={()=>change(n)}>{n} jours</button>)}</div>
    <section className={css.panel}><h2>Coûts officiels OpenAI</h2>
      {official.status==='connected'?<><div className={css.modalTotal}><span>Projet H+ · {range} jours</span><strong>{dollars(official.total)}</strong></div><p className={css.muted}>Données de facturation OpenAI · jours UTC · tous les utilisateurs du projet. À ne pas additionner au journal H+ ci-dessous.</p>
      {[...official.days].reverse().map(day=><details key={day.date} className={css.operation}><summary>{short(day.date)} · {dollars(day.total)}</summary>{day.items.length?day.items.map(item=><div key={item.label} className={css.module}><span>{item.label}</span><b>{dollars(item.amount)}</b></div>):<p className={css.muted}>Aucun coût reporté.</p>}</details>)}</>:<p className={css.muted}>{official.status==='loading'?'Chargement des coûts OpenAI…':official.status==='not_configured'?'Connexion officielle à configurer sur le serveur.':'Coûts officiels momentanément indisponibles.'}</p>}
    </section>
    {error?<p role="alert" className={css.notice}>{error}</p>:!data?<p role="status">Chargement du budget…</p>:<>
      <section className={css.hero}><span>Coûts calculés · {range} jours</span><strong>{dollars(calculated(data.total))}</strong><small>{short(data.from)} – {short(data.to)} · heure de Paris</small>
        <div className={css.kpis}><div>Aujourd’hui <b>{dollars(data.days.length?calculated(data.days[data.days.length-1].total):0)}</b></div><div>Hier <b>{dollars(data.days.length>1?calculated(data.days[data.days.length-2].total):0)}</b></div></div>
        <Breakdown amount={data.total}/>
        <small>Hors historique non vérifié et provisions. Ce montant n’est pas une facture.{data.total.unpriced>0?' · '+data.total.unpriced+' opérations sans prix connu.':''}</small>
      </section>
      <section className={css.panel}><h2>Par journée</h2><p className={css.muted}>Journal brut · touche un jour pour ouvrir son détail.</p><div className={css.chart} aria-label="Montants journaliers du journal brut">
        {data.days.map(d=><button key={d.date} aria-label={short(d.date)+' : '+dollars(d.total.raw)} aria-haspopup="dialog" title={short(d.date)+' · '+dollars(d.total.raw)} onClick={()=>setSelected(d.date)}><span className={css.track}><span style={{height:Math.max(d.total.raw!==0?4:1,Math.abs(d.total.raw)/max*100)+'%'}} className={d.total.raw<0?css.credit:css.bar}/></span></button>)}</div><div className={css.axis}><span>{short(data.from)}</span><span>{short(data.to)}</span></div>
        <div className={css.daily}>{[...data.days].reverse().map(d=><button key={d.date} aria-haspopup="dialog" onClick={()=>setSelected(d.date)}><span>{short(d.date)}</span><b>{dollars(d.total.raw)}</b><span>›</span></button>)}</div>
      </section>
      <section className={css.panel}><h2>Par module</h2><p className={css.muted}>Coûts calculés, historique et provisions séparés.</p>{modules.length===0?<p className={css.muted}>Aucune écriture enregistrée.</p>:renderModules(data.modules)}</section>
      <p className={css.notice}>Le journal brut reprend les montants enregistrés, même les estimations anciennes. Les provisions ne sont pas des dépenses confirmées ; les réservations vocales rapprochées sont rattachées à leur jour de clôture. Les coûts sans prix connu, les opérations non journalisées et les abonnements fixes ne permettent pas un total exhaustif.{!data.extended?' La migration de suivi détaillé n’est pas disponible sur ce compte.':''}</p>
      <button className={css.link} onClick={()=>router.push('/dashboard/english/budget')}>Ouvrir le budget détaillé English Coach ›</button>
      <dialog ref={modal} className={css.modal} aria-labelledby="budget-day-title" onClose={()=>setSelected('')} onClick={e=>{if(e.target===e.currentTarget)close();}}>
        {active&&<div className={css.modalContent}>
          <div className={css.modalHead}><div><p className={css.muted}>Détail journalier · USD</p><h2 id="budget-day-title">{long(active.date)}</h2></div><button autoFocus onClick={close} aria-label="Fermer le détail">×</button></div>
          <div className={css.modalScroll}><div className={css.modalTotal}><span>Coûts calculés</span><strong>{dollars(calculated(active.total))}</strong></div><Breakdown amount={active.total}/>
            <h3>Par module</h3>{Object.keys(active.modules).length?renderModules(active.modules):<p className={css.muted}>Aucune écriture enregistrée.</p>}
            {active.details.length>0&&<><h3>Par type d’opération</h3>{[...active.details].sort((a,b)=>Math.abs(b.amount.total+b.amount.provisional)-Math.abs(a.amount.total+a.amount.provisional)).map((d,i)=><div className={css.operation} key={i}><div><b>{d.service}</b><small>{data.labels[d.module]||d.module} · {d.provider}{d.model?' · '+d.model:''}</small><small>{d.amount.calls} écriture{d.amount.calls===1?'':'s'} · {d.amount.tokens.toLocaleString('fr-FR')} tokens{d.amount.unpriced?' · '+d.amount.unpriced+' sans prix connu':''}</small></div><div><b>{dollars(d.amount.total+d.amount.provisional)}</b><small>{d.amount.unpriced?'Prix inconnu':d.amount.provisional!==0?'Provision':d.amount.historical!==0?'Historique':d.amount.measured!==0?'Mesuré':'Estimé'}</small></div></div>)}</>}
          </div><button className={css.closeButton} onClick={close}>Fermer</button>
        </div>}
      </dialog>
    </>}
  </main>;
}
