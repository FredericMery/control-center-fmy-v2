'use client';
import {useCallback,useEffect,useState} from 'react';
import {workspaceRequest} from './workspaceClient';
import {shortcutRun,publicInstallLink} from '@/lib/calendar/workspace/iphoneOnboarding';
import {MULTI_SHORTCUT_NAME,multiShortcutPrompt} from '@/lib/calendar/workspace/iphoneMultiOnboarding';
import ui from './IPhoneSyncSetup.module.css';
import styles from './Workspace.module.css';
type Status={connected:boolean;pairPending:boolean;catalog:string[];selected:string[];revision:number;catalogAt:string|null;lastSync:string|null;calendars:{name:string;color?:string;count:number|null;lastCapture:string|null;review:boolean;stale:boolean}[]};
const API='/api/calendar/iphone-multi';
const date=(v:string|null)=>v?new Date(v).toLocaleString('fr-FR',{dateStyle:'short',timeStyle:'short'}):'—';
export default function IPhoneMultiSetup({onRefresh}:{onRefresh:()=>void}){
  const [status,setStatus]=useState<Status|null>(null),[selection,setSelection]=useState<string[]>([]),[revision,setRevision]=useState<number|null>(null),[dirty,setDirty]=useState(false),[busy,setBusy]=useState(false),[consent,setConsent]=useState(false),[code,setCode]=useState(''),[expires,setExpires]=useState(''),[notice,setNotice]=useState(''),[error,setError]=useState(''),[origin,setOrigin]=useState('');
  const load=useCallback(async()=>{try{const s:Status=await workspaceRequest(API);setStatus(s);if(!dirty){setSelection(s.selected);setRevision(s.revision);}if(s.connected&&!s.pairPending)setCode('');setError('');}catch(e){setError(e instanceof Error?e.message:'Connexion indisponible.');}},[dirty]);
  useEffect(()=>{setOrigin(window.location.origin);void load();const focus=()=>{if(document.visibilityState==='visible')void load();};window.addEventListener('focus',focus);document.addEventListener('visibilitychange',focus);return()=>{window.removeEventListener('focus',focus);document.removeEventListener('visibilitychange',focus);};},[load]);
  const install=publicInstallLink(process.env.NEXT_PUBLIC_HPLUS_MULTI_SHORTCUT_URL,origin);
  const perform=async(fn:()=>Promise<void>)=>{setBusy(true);setError('');setNotice('');try{await fn();}catch(e){setError(e instanceof Error?e.message:'Opération impossible.');}finally{setBusy(false);}};
  const copy=async(s:string)=>{try{await navigator.clipboard.writeText(s);setNotice('Copié.');}catch{setError('Copie automatique indisponible. Sélectionne le texte manuellement.');}};
  const save=()=>perform(async()=>{const s:Status=await workspaceRequest(API,'PATCH',{selected:selection,revision});setDirty(false);setStatus(s);setSelection(s.selected);setRevision(s.revision);setNotice('Choix enregistré. Lance une synchronisation pour actualiser les créneaux.');onRefresh();});
  return <section className={ui.panel} aria-label="Mes agendas iPhone V2">
    <div className={ui.heading}><span className={ui.calendarIcon} aria-hidden="true">▦</span><div><h2>Mes agendas iPhone</h2><p>Multi-agendas · lecture seule</p></div></div>
    <div className={ui.wait} role="status"><span className={ui.statusDot} data-ready={!!status?.connected}/>{status?.connected?'iPhone V2 associé':status?.pairPending?'Association en attente':status?'Non associé':'Vérification…'}<p>La connexion V1 et les autres calendriers restent inchangés.</p></div>
    {error&&<div role="alert" className={styles.error}>{error}</div>}{notice&&<div role="status" className={ui.info}>{notice}</div>}
    <div className={ui.callout}>
      <strong>{status?.connected?'Raccourci iPhone V2':'1 · Installer le raccourci iPhone'}</strong>
      <p>Télécharge le raccourci Apple signé fourni par H+, puis ouvre le fichier téléchargé et ajoute-le dans Raccourcis. Aucun Mac ni AirDrop nécessaire.</p>
      <a className={ui.primary} href="/shortcuts/HPlus-Multi-Agendas.shortcut" download="HPlus-Multi-Agendas.shortcut">↓ Télécharger le raccourci V2</a>
      {install&&<a className={ui.secondary} href={install}>Autre méthode · ouvrir le lien iCloud ↗</a>}
      <details className={ui.details}><summary>Le fichier ne s’ouvre pas ?</summary><p>Ouvre H+ dans Safari sur ton iPhone. Après le téléchargement, dans Fichiers → Téléchargements, touche HPlus-Multi-Agendas.shortcut et confirme l’ajout dans Raccourcis. Vérifie que le raccourci porte le nom « H+ Multi-agendas ».</p><p>Le modèle est destiné à H+ en production. La première exécution demande une clé personnelle, générée ci-dessous. Ne partage jamais cette clé.</p><details className={ui.details}><summary>Instructions techniques du raccourci</summary><button className={ui.secondary} onClick={()=>void copy(multiShortcutPrompt())}>Copier le prompt technique</button><textarea value={multiShortcutPrompt()} readOnly rows={6} aria-label="Prompt du raccourci V2"/></details></details>
    </div>
    {status&&!status.connected&&<><label className={ui.consent}><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/><span>Je suis autorisé à transmettre les noms de mes agendas et les plages occupées de ceux que je sélectionne. Aucun détail de rendez-vous n’est transmis.</span></label>
    <button className={ui.primary} disabled={!consent||busy} onClick={()=>void perform(async()=>{const r=await workspaceRequest(API,'POST',{consent:true});setCode(r.code);setExpires(r.expiresAt);await load();})}>2 · Créer ma clé V2</button></>}
    {code&&<div className={ui.callout}><strong>Clé personnelle valable jusqu’à {date(expires)}</strong><textarea className={styles.input} readOnly rows={2} value={code} aria-label="Clé d’association V2"/><button className={ui.secondary} onClick={()=>void copy(code)}>Copier la clé</button><a className={ui.primary} href={shortcutRun(MULTI_SHORTCUT_NAME,true)}>3 · Associer mon iPhone ↗</a></div>}
    
    {status?.connected&&<>
      <div className={ui.callout}><strong>{status.catalog.length} agendas détectés</strong><p>Dernière détection : {date(status.catalogAt)}. Seuls les agendas comportant au moins un événement dans les 30 jours sont détectables. Deux agendas de même nom ne sont pas distingués : ne les sélectionne pas s’ils sont homonymes.</p></div>
      {status.catalog.map(name=>{const c=status.calendars.find(x=>x.name===name);return <label key={name} className={ui.consent}><input type="checkbox" checked={selection.includes(name)} disabled={busy} onChange={e=>{setDirty(true);setSelection(old=>e.target.checked?[...old,name]:old.filter(x=>x!==name));}}/><span><strong><span style={{display:'inline-block',width:10,height:10,borderRadius:'50%',marginRight:8,background:c?.color||'#A8D9D0'}}/>{name}</strong>{c&&<small style={{display:'block'}}>{c.count===null?'Lecture en attente':c.count+' rendez-vous lus'} · {c.review?'À revérifier':c.stale?'À actualiser':'Vérifié'}</small>}</span></label>;})}
      <button className={ui.primary} disabled={!dirty||busy||selection.length>20} onClick={()=>void save()}>Enregistrer mes choix ({selection.length})</button>
      {dirty&&<button className={ui.secondary} onClick={()=>{setSelection(status.selected);setRevision(status.revision);setDirty(false);}}>Annuler les modifications</button>}
      <a className={ui.secondary} href={shortcutRun(MULTI_SHORTCUT_NAME)}>Synchroniser maintenant ↗</a>
      <p className={ui.hint}>Dernière synchronisation complète : {date(status.lastSync)}. Après une lecture vide ou une baisse importante, refais une lecture dans au moins 5 minutes.</p>
      <button className={ui.textButton} disabled={busy} onClick={()=>{if(window.confirm('Déconnecter uniquement la V2 ? Les calendriers iPhone et la V1 restent intacts.'))void perform(async()=>{await workspaceRequest(API,'DELETE');setDirty(false);setConsent(false);setCode('');setStatus(null);await load();onRefresh();});}}>Déconnecter la V2</button>
    </>}
    <button className={ui.secondary} disabled={busy} onClick={()=>void perform(async()=>{await load();onRefresh();})}>↻ Actualiser la connexion</button>
  </section>;
}
