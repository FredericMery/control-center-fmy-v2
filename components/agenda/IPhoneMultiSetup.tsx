'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {workspaceRequest} from './workspaceClient';
import {shortcutRun} from '@/lib/calendar/workspace/iphoneOnboarding';
import {MULTI_SHORTCUT_NAME,multiShortcutPrompt} from '@/lib/calendar/workspace/iphoneMultiOnboarding';
import ui from './IPhoneSyncSetup.module.css';
import styles from './Workspace.module.css';

type Status={connected:boolean;pairPending:boolean;catalog:string[];selected:string[];revision:number;catalogAt:string|null;lastSync:string|null;showTitles:boolean;titlesReceivedAt:string|null;calendars:{name:string;color?:string;count:number|null;lastCapture:string|null;review:boolean;stale:boolean}[]};
const API='/api/calendar/iphone-multi';
const date=(v:string|null)=>v?new Date(v).toLocaleString('fr-FR',{dateStyle:'short',timeStyle:'short'}):'—';
export default function IPhoneMultiSetup({onRefresh}:{onRefresh:()=>void}){
  const [status,setStatus]=useState<Status|null>(null),[selection,setSelection]=useState<string[]>([]),[revision,setRevision]=useState<number|null>(null),[dirty,setDirty]=useState(false),[busy,setBusy]=useState(false),[consent,setConsent]=useState(false),[code,setCode]=useState(''),[expires,setExpires]=useState(''),[notice,setNotice]=useState(''),[error,setError]=useState(''),[copied,setCopied]=useState(false),[showTitles,setShowTitles]=useState(false);
  const codeRef=useRef<HTMLTextAreaElement>(null);
  const load=useCallback(async()=>{try{const s:Status=await workspaceRequest(API);setStatus(s);if(!dirty){setSelection(s.selected);setRevision(s.revision);setShowTitles(s.showTitles===true);}if(s.connected&&!s.pairPending)setCode('');setError('');}catch(e){setError(e instanceof Error?e.message:'Connexion indisponible.');}},[dirty]);
  useEffect(()=>{void load();const focus=()=>{if(document.visibilityState==='visible')void load();};window.addEventListener('focus',focus);document.addEventListener('visibilitychange',focus);return()=>{window.removeEventListener('focus',focus);document.removeEventListener('visibilitychange',focus);};},[load]);
  const perform=async(fn:()=>Promise<void>)=>{setBusy(true);setError('');setNotice('');try{await fn();}catch(e){setError(e instanceof Error?e.message:'Opération impossible.');}finally{setBusy(false);}};
  const selectCode=()=>{const el=codeRef.current;if(!el)return;el.focus();el.select();el.setSelectionRange(0,el.value.length);};
  // Safari/PWA: synchronous selection/copy must happen inside the user's tap.
  // If the native copy is refused, try the modern clipboard API, then leave text selected.
  const copyCode=async()=>{
    setError('');setNotice('');setCopied(false);
    if(!code)return;
    try{selectCode();if(document.execCommand('copy')){setCopied(true);setNotice('Clé copiée. Ouvre Raccourcis et colle-la.');return;}}catch{}
    try{if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(code);setCopied(true);setNotice('Clé copiée. Ouvre Raccourcis et colle-la.');return;}}catch{}
    selectCode();setError('Copie automatique refusée : la clé est sélectionnée. Touche Copier dans le menu iPhone.');
  };
  const save=()=>perform(async()=>{
    const s:Status=await workspaceRequest(API,'PATCH',{selected:selection,revision,showTitles});
    setDirty(false);setStatus(s);setSelection(s.selected);setRevision(s.revision);setShowTitles(s.showTitles===true);setNotice('Enregistré. Lance la synchronisation pour actualiser les rendez-vous.');onRefresh();
  });
  const startPair=()=>perform(async()=>{const r=await workspaceRequest(API,'POST',{consent:true});setCode(r.code);setExpires(r.expiresAt);setCopied(false);await load();});
  const download=<a className={ui.secondary} href="/shortcuts/HPlus-Multi-Agendas.shortcut?v=titles-v1" download="H+ Multi-agendas.shortcut">↓ {status?.connected?'Mettre à jour le raccourci':'Télécharger le raccourci'}</a>;
  const refresh=<button className={ui.secondary} disabled={busy} onClick={()=>void perform(async()=>{await load();onRefresh();})}>↻ Actualiser</button>;
  const instructions=<details className={ui.details}><summary>Besoin d’aide ?</summary><p>Sur iPhone, ouvre le fichier téléchargé dans Fichiers → Téléchargements et ajoute-le dans Raccourcis. Le raccourci doit s’appeler exactement « H+ Multi-agendas ». Si son nom est différent, fais un appui long puis Renommer. Si iOS le propose, remplace l’ancienne version sans la supprimer au préalable.</p><p>Si aucun agenda ne s’affiche, crée un rendez-vous test dans les 30 prochains jours. Les agendas homonymes ne sont pas distingués.</p><details className={ui.details}><summary>Instructions techniques</summary><textarea value={multiShortcutPrompt()} readOnly rows={5} aria-label="Prompt technique"/></details></details>;
  return <section className={ui.panel} aria-label="Mes agendas iPhone">
    <div className={ui.heading}><span className={ui.calendarIcon} aria-hidden="true">▦</span><div><h2>Mes agendas iPhone</h2><p className={ui.statusLine}><span className={ui.statusDot} data-ready={!!status?.connected}/>{status?.connected?(status.pairPending?'Connecté · Réassociation en attente':'Connecté'):status?.pairPending?'Association en attente':status?'Non connecté':'Vérification…'}</p></div></div>
    {error&&<div role="alert" className={styles.error}>{error}</div>}{notice&&<div role="status" className={ui.info}>{notice}</div>}
    {!status&&refresh}
    {status&&!status.connected&&!code&&<>
      {download}
      <label className={ui.consent}><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/><span>J’autorise le partage des noms de mes agendas et des horaires occupés.</span></label>
      <button className={ui.primary} disabled={!consent||busy} onClick={()=>void startPair()}>Connecter mon iPhone →</button>
      {instructions}
    </>}
    {code&&<div className={ui.callout}><strong>{status?.connected?'Réassocier mon iPhone':'Ta clé de connexion'}</strong><p>Copie la clé puis ouvre Raccourcis. Colle-la lorsque le raccourci la demande. Valable jusqu’à {date(expires)}. Ne la partage pas.</p><textarea ref={codeRef} className={styles.input} readOnly rows={2} value={code} aria-label="Clé d’association V2" onClick={selectCode}/><button className={ui.secondary} onClick={()=>void copyCode()}>{copied?'✓ Clé copiée':'Copier la clé'}</button><a className={ui.primary} href={shortcutRun(MULTI_SHORTCUT_NAME,true)}>Ouvrir Raccourcis ↗</a>{refresh}<button className={ui.textButton} disabled={busy} onClick={()=>void startPair()}>Générer une nouvelle clé</button><button className={ui.textButton} onClick={()=>{setCode('');setCopied(false);}}>Retour</button></div>}
    {status?.connected&&!code&&<>
      <p className={ui.hint}>{status.selected.length} agenda{status.selected.length!==1?'s':''} sélectionné{status.selected.length!==1?'s':''} · Dernière sync. {date(status.lastSync)}</p>
      {status.catalog.length===0&&<p>Ouvre le raccourci pour détecter tes agendas.</p>}
      <div className={ui.multiList}>
      {status.catalog.map(name=>{const c=status.calendars.find(x=>x.name===name);return <label key={name} className={ui.multiItem}><span className={ui.multiColor} style={{background:c?.color||'#5e7783'}}/><span className={ui.multiName}><strong>{name}</strong>{c&&<small>{c.count===null?'En attente':c.count+' RDV'}{c.review?' · À confirmer':c.stale?' · À actualiser':''}</small>}</span><input aria-label={name} type="checkbox" checked={selection.includes(name)} disabled={busy} onChange={e=>{setDirty(true);setSelection(old=>e.target.checked?[...old,name]:old.filter(x=>x!==name));}}/></label>;})}
      </div>
      {status.catalog.length>0&&<label className={ui.multiItem}><span className={ui.multiName}><strong>Afficher le nom des RDV</strong><small>J’autorise le partage des titres de mes agendas sélectionnés.</small></span><input aria-label="Afficher le nom des rendez-vous" type="checkbox" checked={showTitles} disabled={busy||(selection.length===0&&!showTitles)} onChange={e=>{setDirty(true);setShowTitles(e.target.checked);}}/></label>}
      {showTitles&&!status.titlesReceivedAt&&<div className={ui.callout}><p>Installe la dernière version pour afficher les noms des RDV, puis enregistre tes choix et synchronise. Ta connexion existante est conservée.</p>{download}</div>}
      {dirty?<button className={ui.primary} disabled={busy||selection.length>20} onClick={()=>void save()}>Enregistrer mes choix</button>:<a className={ui.primary} href={shortcutRun(MULTI_SHORTCUT_NAME)}>Synchroniser maintenant ↗</a>}
      {dirty&&<button className={ui.textButton} onClick={()=>{setSelection(status.selected);setRevision(status.revision);setShowTitles(status.showTitles===true);setDirty(false);}}>Annuler les changements</button>}
      {refresh}
      {status.calendars.some(c=>c.review)&&<p className={ui.hint}>Une deuxième lecture est nécessaire dans 5 min.</p>}
      <details className={ui.details}><summary>Gérer la connexion</summary>{download}<button className={ui.secondary} disabled={busy||dirty} onClick={()=>void startPair()}>Réassocier mon iPhone</button><p className={ui.hint}>Génère une nouvelle clé sans effacer tes agendas. L’ancienne clé V2 cesse de fonctionner seulement lorsque la nouvelle association réussit.</p>{instructions}<button className={ui.textButton} disabled={busy} onClick={()=>{if(window.confirm('Déconnecter uniquement la V2 ? Les calendriers iPhone et la V1 restent intacts.'))void perform(async()=>{await workspaceRequest(API,'DELETE');setDirty(false);setConsent(false);setCode('');setStatus(null);await load();onRefresh();});}}>Déconnecter mon iPhone</button></details>
    </>}
  </section>;
}
