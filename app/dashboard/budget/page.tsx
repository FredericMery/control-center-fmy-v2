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
type Selection={source:'official'|'journal';date:string};
function DailyChart({days,from,to,onSelect,label}:{days:{date:string;total:number}[];from:string;to:string;onSelect:(date:string)=>void;label:string}){
  const scroll=useRef<HTMLDivElement>(null);
  const max=Math.max(0.000001,...days.map(d=>Math.abs(d.total)));
  const hasCredit=days.some(d=>d.total<0);
  useEffect(()=>{const el=scroll.current;if(el)el.scrollLeft=el.scrollWidth;},[from,to]);
  return <div className={css.chartWrap}>
    <div className={css.chartScroller} ref={scroll} tabIndex={0} aria-label={label+' · faire défiler les jours'}>
      <div className={css.chartPlot} style={{minWidth:Math.max(0,days.length*23)+'px'}}>
        {days.map((d,i)=><button type="button" className={css.chartDay} key={d.date} aria-label={long(d.date)+' : '+dollars(d.total)} aria-haspopup="dialog" title={short(d.date)+' · '+dollars(d.total)} onClick={()=>onSelect(d.date)}>
          <span className={css.chartColumn} data-credit={hasCredit}>
            <span className={css.chartPositive}>{d.total>=0&&<span className={d.total===0?css.zeroBar:css.realBar} style={{height:Math.max(2,Math.abs(d.total)/max*100)+'%'}}/>}</span>
            {hasCredit&&<span className={css.chartNegative}>{d.total<0&&<span className={css.refundBar} style={{height:Math.max(4,Math.abs(d.total)/max*100)+'%'}}/>}</span>}
          </span>
          <span className={css.chartLabel}>{days.length<=14||i%7===0||i===days.length-1?String(Number(d.date.slice(-2))):'\u00a0'}</span>
        </button>)}
      </div>
    </div>
    <div className={css.axis}><span>{short(from)}</span><span>{short(to)}</span></div>
    {hasCredit&&<p className={css.muted}>Les barres violettes représentent les crédits ou ajustements négatifs.</p>}
    <label className={css.dateSelect}>Ouvrir une journée <select aria-label={label+' : choisir une date'} value="" onChange={e=>{if(days.some(d=>d.date===e.target.value))onSelect(e.target.value);}}><option value="" disabled>Choisir une date</option>{[...days].reverse().map(d=><option key={d.date} value={d.date}>{short(d.date)}</option>)}</select></label>
  </div>;
}
function PrivateBudgetPage(){
  const router=useRouter();
  const [official,setOfficial]=useState<OfficialCosts|{status:'loading'|'not_configured'|'unavailable'}>({status:'loading'});
  const [range,setRange]=useState(30),[data,setData]=useState<Report|null>(null),[error,setError]=useState('');
  const [selected,setSelected]=useState<Selection|null>(null),[refresh,setRefresh]=useState(0),[journalOpen,setJournalOpen]=useState(false),modal=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const abort=new AbortController();
    async function run(){
      try{
        const res=await fetch('/api/budget?days='+range,{headers:await getAuthHeaders(false),cache:'no-store',signal:abort.signal});
        const json=await res.json();
        if(!res.ok)throw new Error(json.error||'Chargement impossible.');
        if(!abort.signal.aborted){setData(json);setError('');}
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
  const officialDay=selected?.source==='official'&&official.status==='connected'?official.days.find(d=>d.date===selected.date):undefined;
  const journalDay=selected?.source==='journal'?data?.days.find(d=>d.date===selected.date):undefined;
  const hasDetail=Boolean(officialDay||journalDay);
  useEffect(()=>{
    const dialog=modal.current;
    if(!dialog)return;
    if(hasDetail&&!dialog.open)dialog.showModal();
    if(!hasDetail&&dialog.open)dialog.close();
    if(hasDetail){const old=document.body.style.overflow;document.body.style.overflow='hidden';return()=>{document.body.style.overflow=old;};}
  },[hasDetail]);
  function reset(){setOfficial({status:'loading'});setSelected(null);setData(null);setError('');}
  function change(n:number){if(n===range)return;reset();setRange(n);}
  const close=()=>{modal.current?.close();setSelected(null);};
  function renderModules(values:Record<string,Amount>){
    const entries=Object.entries(values).sort((a,b)=>Math.abs(calculated(b[1]))-Math.abs(calculated(a[1])));
    const max=Math.max(0.000001,...entries.map(([,m])=>Math.abs(calculated(m))));
    return entries.map(([id,m])=><div key={id} className={css.moduleRow}><div className={css.module}><span className={css.dot} style={{background:palette[id]||palette.other}}/><div><b>{data?.labels[id]||id}</b><small>{m.calls} écritures{m.historical!==0?' · historique '+dollars(m.historical):''}{m.provisional!==0?' · provision '+dollars(m.provisional):''}</small></div><strong>{dollars(calculated(m))}</strong></div><div className={css.moduleTrack}><span style={{width:Math.abs(calculated(m))/max*100+'%',background:palette[id]||palette.other}}/></div></div>);
  }
  return <main className={css.page}>
    <header className={css.header}><button onClick={()=>router.push('/dashboard')}>‹ Accueil</button><button onClick={()=>{reset();setRefresh(n=>n+1)}}>↻ Actualiser</button></header>
    <div><h1>Budget IA</h1><p className={css.muted}>Dépenses du projet H+ · USD</p></div>
    <div className={css.filters}>{[7,30,90].map(n=><button key={n} aria-pressed={range===n} onClick={()=>change(n)}>{n} jours</button>)}</div>
    {official.status==='connected'?<>
      <section className={css.hero}><div className={css.heroTop}><span>Coûts officiels OpenAI</span><span className={css.live}><i/> Connecté</span></div>
        <strong>{dollars(official.total)}</strong><small>{short(official.from)} – {short(official.to)} · {range} jours · UTC</small>
        <div className={css.kpis}><div>Moyenne par jour <b>{dollars(official.total/Math.max(1,official.days.length))}</b></div><div>Dernier jour <b>{dollars(official.days.at(-1)?.total??0)}</b></div></div>
        <small>Facturation du projet OpenAI, tous utilisateurs inclus. Les données récentes peuvent évoluer.</small>
      </section>
      <section className={css.panel}><div className={css.heading}><h2>Dépenses journalières</h2><span className={css.chartLegend}><i/> OpenAI</span></div><p className={css.muted}>Touche une barre pour consulter son détail. Fais défiler pour les jours précédents.</p>
        <DailyChart days={official.days} from={official.from} to={official.to} label="Dépenses OpenAI" onSelect={date=>setSelected({source:'official',date})}/>
      </section>
    </>:<section className={css.hero}><div className={css.heroTop}><span>Coûts officiels OpenAI</span></div><strong>—</strong><p role="status" className={css.muted}>{official.status==='loading'?'Chargement des coûts OpenAI…':official.status==='not_configured'?'Connexion officielle à configurer sur le serveur.':'Coûts officiels momentanément indisponibles.'}</p></section>}
    {official.status==='connected'&&<section className={css.panel}><h2>Dépenses officielles par application</h2><p className={css.muted}>La répartition repose exclusivement sur des clés API dédiées et identifiées. Les dépenses historiques sans attribution fiable restent non attribuées.</p>
      {Object.entries(official.modules).length?Object.entries(official.modules).sort((a,b)=>Math.abs(b[1])-Math.abs(a[1])).map(([id,amount])=><div className={css.moduleRow} key={id}><div className={css.module}><span className={css.dot} style={{background:palette[id]||palette.other}}/><div><b>{id==='unknown'?'Non attribué à une application':(data?.labels[id]||({english:'English Coach',agenda:'Agenda',assistant:'Assistant H+',memoire:'Mémoire',emails:'E-mails',courrier:'Courrier',reunions:'Réunions',depenses:'Notes de frais',taches:'Tâches',other:'Autres modules'} as Record<string,string>)[id]||id)}</b></div><strong>{dollars(amount)}</strong></div><div className={css.moduleTrack}><span style={{width:Math.abs(amount)/Math.max(0.000001,...Object.values(official.modules).map(Math.abs))*100+'%',background:palette[id]||palette.other}}/></div></div>):<p className={css.muted}>Aucun coût reporté.</p>}
      <details className={css.officialDetails}><summary>Voir les postes de facturation OpenAI</summary>{official.items.map(item=><div key={item.label} className={css.operation}><div>{item.label}</div><b>{dollars(item.amount)}</b></div>)}</details>
    </section>}
    <section className={css.panel}><button type="button" className={css.journalToggle} aria-expanded={journalOpen} aria-controls="budget-journal" onClick={()=>setJournalOpen(v=>!v)}><span><b>Journal interne H+</b><small>Historique, provisions et détail des opérations</small></span><span aria-hidden>{journalOpen?'−':'+'}</span></button>
      {journalOpen&&<div id="budget-journal" className={css.journalBody}>{error?<p role="alert" className={css.notice}>{error}</p>:!data?<p role="status" className={css.muted}>Chargement du journal…</p>:<>
        <div className={css.modalTotal}><span>Coûts calculés · heure de Paris · estimations internes</span><strong>{dollars(calculated(data.total))}</strong></div><Breakdown amount={data.total}/><h2>Estimations par module H+</h2><p className={css.muted}>Journal du compte uniquement. Ce n’est pas une ventilation de la facture OpenAI.</p>{Object.keys(data.modules).length?renderModules(data.modules):<p className={css.muted}>Aucune écriture enregistrée.</p>}
        <p className={css.muted}>Journal brut par journée · sélectionne une barre pour le détail.</p>
        <DailyChart days={data.days.map(d=>({date:d.date,total:d.total.raw}))} from={data.from} to={data.to} label="Journal interne H+" onSelect={date=>setSelected({source:'journal',date})}/>
        <p className={css.notice}>Ces montants ne doivent pas être additionnés aux coûts officiels. Le journal inclut les écritures anciennes et les provisions, qui ne sont pas des dépenses confirmées. Les réservations vocales rapprochées sont rattachées à leur jour de clôture. Les coûts sans prix connu, les opérations non journalisées et les abonnements fixes ne permettent pas un total exhaustif.{!data.extended?' La migration de suivi détaillé n’est pas disponible sur ce compte.':''}{data.total.unpriced?' · '+data.total.unpriced+' opérations sans prix connu.':''}</p>
        <button className={css.link} onClick={()=>router.push('/dashboard/english/budget')}>Ouvrir le budget détaillé English Coach ›</button>
      </>}</div>}
    </section>
    <dialog ref={modal} className={css.modal} aria-labelledby="budget-day-title" onClose={()=>setSelected(null)} onClick={e=>{if(e.target===e.currentTarget)close();}}>
      {selected&&hasDetail&&<div className={css.modalContent}>
        <div className={css.modalHead}><div><p className={css.muted}>{officialDay?'Facturation OpenAI · UTC':'Journal interne H+ · heure de Paris'}</p><h2 id="budget-day-title">{long(selected.date)}</h2></div><button autoFocus onClick={close} aria-label="Fermer le détail">×</button></div>
        <div className={css.modalScroll}>
          {officialDay&&<><div className={css.modalTotal}><span>Coûts officiels</span><strong>{dollars(officialDay.total)}</strong></div><h3>Par poste OpenAI</h3>{officialDay.items.length?officialDay.items.map(item=><div key={item.label} className={css.operation}><div>{item.label}</div><b>{dollars(item.amount)}</b></div>):<p className={css.muted}>Aucun coût reporté pour cette journée.</p>}<p className={css.notice}>Postes de facturation OpenAI pour le projet, sans attribution aux modules H+.</p></>}
          {journalDay&&data&&<><div className={css.modalTotal}><span>Coûts calculés</span><strong>{dollars(calculated(journalDay.total))}</strong></div><Breakdown amount={journalDay.total}/><h3>Par module</h3>{Object.keys(journalDay.modules).length?renderModules(journalDay.modules):<p className={css.muted}>Aucune écriture enregistrée.</p>}
          {journalDay.details.length>0&&<><h3>Par type d’opération</h3>{[...journalDay.details].sort((a,b)=>Math.abs(b.amount.total+b.amount.provisional)-Math.abs(a.amount.total+a.amount.provisional)).map((d,i)=><div className={css.operation} key={i}><div><b>{d.service}</b><small>{data.labels[d.module]||d.module} · {d.provider}{d.model?' · '+d.model:''}</small><small>{d.amount.calls} écritures · {d.amount.tokens.toLocaleString('fr-FR')} tokens{d.amount.unpriced?' · '+d.amount.unpriced+' sans prix connu':''}</small></div><div><b>{dollars(d.amount.total+d.amount.provisional)}</b><small>{d.amount.unpriced?'Prix inconnu':d.amount.provisional!==0?'Provision':d.amount.historical!==0?'Historique':d.amount.measured!==0?'Mesuré':'Estimé'}</small></div></div>)}</>}</>}
        </div><button className={css.closeButton} onClick={close}>Fermer</button>
      </div>}
    </dialog>
  </main>;
}
