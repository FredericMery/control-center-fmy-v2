'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {workspaceRequest} from './workspaceClient';
import {useAuthStore} from '@/store/authStore';
import {beginSyncWatch,validSyncWatch,syncPhase,isSyncWaiting,syncReturnLink,type SyncWatch,type SyncPhase} from '@/lib/calendar/workspace/iphoneMultiProgress';
import {shortcutRun} from '@/lib/calendar/workspace/iphoneOnboarding';
import {MULTI_SHORTCUT_NAME,MULTI_SHORTCUT_ICLOUD,MULTI_SHORTCUT_FILE,MULTI_SHORTCUT_DOWNLOAD} from '@/lib/calendar/workspace/iphoneMultiOnboarding';
import ui from './IPhoneSyncSetup.module.css';
import styles from './Workspace.module.css';

type Status={horizonDays:number;coveredDays:number|null;dynamicHorizon:boolean;connected:boolean;pairPending:boolean;catalog:string[];selected:string[];revision:number;catalogAt:string|null;lastSync:string|null;lastAttempt?:string|null;showTitles:boolean;maskTitles:boolean;titlesReceivedAt:string|null;calendars:{name:string;color?:string;count:number|null;lastCapture:string|null;review:boolean;stale:boolean}[]};
const API='/api/calendar/iphone-multi';
const date=(v:string|null)=>v?new Date(v).toLocaleString('fr-FR',{dateStyle:'short',timeStyle:'short'}):'—';
export default function IPhoneMultiSetup({onRefresh}:{onRefresh:()=>void}){
  const [status,setStatus]=useState<Status|null>(null),[selection,setSelection]=useState<string[]>([]),[revision,setRevision]=useState<number|null>(null),[dirty,setDirty]=useState(false),[busy,setBusy]=useState(false),[consent,setConsent]=useState(false),[code,setCode]=useState(''),[expires,setExpires]=useState(''),[notice,setNotice]=useState(''),[error,setError]=useState(''),[copied,setCopied]=useState(false);
  const uid=useAuthStore(s=>s.user?.id);
  const watchKey=uid?'hplus-multi-progress:'+uid:null;
  const [watch,setWatch]=useState<SyncWatch|null>(null),[phase,setPhase]=useState<SyncPhase|null>(null);
  const [syncHref,setSyncHref]=useState(()=>shortcutRun(MULTI_SHORTCUT_NAME));
  const pending=phase!==null&&isSyncWaiting(phase);
  const codeRef=useRef<HTMLTextAreaElement>(null),loadSeq=useRef(0);
  const refreshRef=useRef(onRefresh);
  useEffect(()=>{refreshRef.current=onRefresh;},[onRefresh]);
  // The return URL contains no credentials, and the callback result is never trusted.
  useEffect(()=>{try{setSyncHref(syncReturnLink(MULTI_SHORTCUT_NAME,window.location.origin));}catch{}},[]);
  const forgetWatch=useCallback(()=>{try{if(watchKey)localStorage.removeItem(watchKey);}catch{}},[watchKey]);
  useEffect(()=>{
    setWatch(null);setPhase(null);
    if(!watchKey)return;
    try{
      const saved=JSON.parse(localStorage.getItem(watchKey)||'null');
      if(validSyncWatch(saved)){setWatch(saved);setPhase('waiting');}
      else localStorage.removeItem(watchKey);
    }catch{}
    // A callback may reopen the website in a new tab; only the account-scoped
    // pending receipt can confirm a sync. Strip Apple's optional result from the address.
    if(location.hash.startsWith('#sync-progress')||location.hash.startsWith('#sync-cancelled')){
      const cancelled=location.hash.startsWith('#sync-cancelled');
      history.replaceState(history.state,'',location.pathname);
      if(cancelled){setWatch(null);setPhase('cancelled');forgetWatch();}
    }
  },[watchKey,forgetWatch]);
  const startTracking=()=>{
    if(!status||pending)return;
    const next=beginSyncWatch(status);setWatch(next);setPhase('waiting');setError('');setNotice('');
    try{if(watchKey)localStorage.setItem(watchKey,JSON.stringify(next));}catch{}
  };
  const stopTracking=()=>{setWatch(null);setPhase('cancelled');forgetWatch();};

  const load=useCallback(async()=>{const seq=++loadSeq.current;try{const s:Status=await workspaceRequest(API);if(seq!==loadSeq.current)return;setStatus(s);if(!dirty){setSelection(s.selected);setRevision(s.revision);}if(s.connected&&!s.pairPending)setCode('');setError('');}catch(e){if(seq===loadSeq.current)setError(e instanceof Error?e.message:'Connexion indisponible.');}},[dirty]);
  useEffect(()=>{void load();const focus=()=>{if(document.visibilityState==='visible')void load();};window.addEventListener('focus',focus);document.addEventListener('visibilitychange',focus);return()=>{window.removeEventListener('focus',focus);document.removeEventListener('visibilitychange',focus);};},[load]);
  // Observe receipts while H+ is visible, and re-check immediately on return.
  useEffect(()=>{
    if(!watch||!pending)return;
    const update=()=>{
      const next=syncPhase(watch,status);
      if(isSyncWaiting(next)){setPhase(next);return;}
      setPhase(next);setWatch(null);forgetWatch();
      if(next==='success'||next==='detected')refreshRef.current();
    };
    update();
    const timer=window.setInterval(update,1000);
    return()=>clearInterval(timer);
  },[watch,pending,status,forgetWatch]);
  useEffect(()=>{
    if(!pending)return;
    const poll=()=>{if(document.visibilityState==='visible')void load();};
    const timer=window.setInterval(poll,3000);
    return()=>clearInterval(timer);
  },[pending,load]);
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
    const s:Status=await workspaceRequest(API,'PATCH',{selected:selection,revision});
    setDirty(false);setStatus(s);setSelection(s.selected);setRevision(s.revision);setNotice('Enregistré. Lance la synchronisation pour actualiser les rendez-vous.');onRefresh();
  });
  const startPair=()=>perform(async()=>{const r=await workspaceRequest(API,'POST',{consent:true,...(!status?.connected?{titlesConsent:true}:{})});setCode(r.code);setExpires(r.expiresAt);setCopied(false);await load();});
  const setTitlePreference=(next:{showTitles?:boolean;maskTitles?:boolean})=>perform(async()=>{
    if(!status||dirty)return;
    const s:Status=await workspaceRequest(API,'PATCH',{selected:status.selected,revision:status.revision,...next});
    setStatus(s);setRevision(s.revision);setNotice(next.showTitles===true?'Autorisation enregistrée. Synchronise pour recevoir les titres.':next.showTitles===false?'Autorisation retirée. Les titres stockés ont été supprimés.':next.maskTitles?'Noms masqués.':'Noms affichés.');onRefresh();
  });
  const setHorizon=(horizonDays:number)=>perform(async()=>{
    if(!status||dirty)return;
    const s:Status=await workspaceRequest(API,'PATCH',{selected:status.selected,revision:status.revision,horizonDays});
    setStatus(s);setRevision(s.revision);setNotice('Durée enregistrée. Lance la synchronisation pour actualiser la période.');onRefresh();
  });
  const download=<a className={ui.secondary} href={MULTI_SHORTCUT_ICLOUD} target="_blank" rel="noopener noreferrer">{status?.connected?'Réinstaller le raccourci':'Installer le raccourci'} ↗</a>;
  const refresh=<button className={ui.secondary} disabled={busy} onClick={()=>void perform(async()=>{await load();onRefresh();})}>↻ Actualiser</button>;
  const instructions=<details className={ui.details}><summary>Besoin d’aide ?</summary><p>Sur la page iCloud, ajoute le raccourci dans Raccourcis. Reviens ensuite dans H+ (ferme la page iCloud si elle est encore ouverte, ou utilise le sélecteur d’apps) et poursuis la connexion. Le raccourci doit s’appeler exactement « H+ Multi-agendas ». Si son nom est différent, fais un appui long puis Renommer. Si iOS le propose, remplace l’ancienne version sans la supprimer au préalable.</p><p><strong>Si iOS bloque le partage de nombreux événements :</strong> Réglages → Apps → Raccourcis → Avancés → Autoriser le partage de grandes quantités de données. Ce réglage concerne tous les raccourcis ; active-le seulement si tu acceptes cet accès, et utilise uniquement des raccourcis de confiance. Tu peux aussi réduire la durée de synchronisation.</p><p><a href={MULTI_SHORTCUT_DOWNLOAD} download={MULTI_SHORTCUT_FILE} target="_blank" rel="noopener noreferrer">Télécharger le fichier signé si le lien iCloud ne fonctionne pas ↗</a></p><p>Si aucun agenda ne s’affiche, crée un rendez-vous test dans les prochains jours. Les agendas homonymes ne sont pas distingués.</p></details>;
  return <section className={ui.panel} aria-label="Mes agendas iPhone">
    <div className={ui.heading}><span className={ui.calendarIcon} aria-hidden="true">▦</span><div><h2>Mes agendas iPhone</h2><p className={ui.statusLine}><span className={ui.statusDot} data-ready={!!status?.connected}/>{status?.connected?(status.pairPending?'Connecté · Réassociation en attente':'Connecté'):status?.pairPending?'Association en attente':status?'Non connecté':'Vérification…'}</p></div></div>
    {phase&&<div id="sync-progress" className={ui.syncProgress} data-phase={phase} role="status" aria-live="polite">
      <div className={ui.syncProgressHeading}><span className={ui.syncProgressIcon} aria-hidden="true">{phase==='success'||phase==='detected'?'✓':pending?'↻':'!'}</span><div><strong>{phase==='success'?'Agendas à jour':phase==='detected'?'Calendriers détectés':phase==='review'?'Nouvelle lecture nécessaire':phase==='timeout'?'Synchronisation non confirmée':phase==='changed'?'Configuration modifiée':phase==='cancelled'?'Suivi interrompu':'Synchronisation en cours'}</strong><small>{phase==='success'?'Données reçues et enregistrées':phase==='detected'?'Choisis les agendas à synchroniser':phase==='catalog'?'Calendriers détectés · réception des RDV en attente':pending?'En attente des données de l’iPhone':phase==='review'?'Les créneaux précédents sont conservés':phase==='timeout'?'Aucune nouvelle réception confirmée':phase==='changed'?'Relance avec ta nouvelle sélection':'Le raccourci peut encore se terminer'}</small></div></div>
      {(pending||phase==='success'||phase==='detected')&&<div className={ui.syncProgressTrack} role="progressbar" aria-label="Synchronisation iPhone" aria-valuetext={phase==='catalog'?'Calendriers détectés, rendez-vous en attente':pending?'En attente des données':'Terminé'} {...(!pending?{'aria-valuenow':100,'aria-valuemin':0,'aria-valuemax':100}:{})}><span/></div>}
      {pending&&<><p>Si Raccourcis reste ouvert, reviens dans H+. La confirmation s’affichera après réception.</p><button className={ui.textButton} type="button" onClick={stopTracking}>Arrêter le suivi</button></>}
      {phase==='review'&&<p>Relance la synchronisation dans au moins 5 minutes pour confirmer les changements.</p>}
      {phase==='timeout'&&<p>Tu peux actualiser ou relancer la synchronisation.</p>}
      {!pending&&<button className={ui.textButton} type="button" onClick={()=>setPhase(null)}>Fermer</button>}
    </div>}
    {error&&<div role="alert" className={styles.error}>{error}</div>}{notice&&<div role="status" className={ui.info}>{notice}</div>}
    {!status&&refresh}
    {status&&!status.connected&&!code&&<>
      {download}
      <p className={ui.hint}>Si iOS bloque la synchronisation à cause du volume des données, consulte l’aide ci-dessous.</p>
      <label className={ui.consent}><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/><span>J’autorise la synchronisation des noms, horaires et titres des rendez-vous de mes agendas sélectionnés, même si les titres sont masqués dans H+.</span></label>
      <button className={ui.primary} disabled={!consent||busy} onClick={()=>void startPair()}>Connecter mon iPhone →</button>
      {instructions}
    </>}
    {code&&<div className={ui.callout}><strong>{status?.connected?'Réassocier mon iPhone':'Ta clé de connexion'}</strong><p>Copie la clé puis ouvre Raccourcis. Colle-la lorsque le raccourci la demande. Valable jusqu’à {date(expires)}. Ne la partage pas.</p><textarea ref={codeRef} className={styles.input} readOnly rows={2} value={code} aria-label="Clé d’association iPhone" onClick={selectCode}/><button className={ui.secondary} onClick={()=>void copyCode()}>{copied?'✓ Clé copiée':'Copier la clé'}</button><a className={ui.primary} href={shortcutRun(MULTI_SHORTCUT_NAME,true)}>Ouvrir Raccourcis ↗</a>{refresh}<button className={ui.textButton} disabled={busy} onClick={()=>void startPair()}>Générer une nouvelle clé</button><button className={ui.textButton} onClick={()=>{setCode('');setCopied(false);}}>Retour</button></div>}
    {status?.connected&&!code&&<>
      <p className={ui.hint}>{status.selected.length} agenda{status.selected.length!==1?'s':''} sélectionné{status.selected.length!==1?'s':''} · Dernière sync. {date(status.lastSync)}</p>
      <label className={ui.multiItem}><span className={ui.multiName}><strong>Durée de synchronisation</strong><small>{status.coveredDays===null?'Aucune période complète reçue':status.coveredDays+' jours reçus lors de la dernière lecture'}</small></span><select className={ui.horizonSelect} aria-label="Durée de synchronisation" value={status.horizonDays} disabled={busy||dirty} onChange={e=>void setHorizon(Number(e.target.value))}>{[30,60,90,180,300].map(days=><option key={days} value={days}>{days} jours</option>)}</select></label>
      {!status.dynamicHorizon&&status.horizonDays!==30&&<p className={ui.hint}>Le raccourci actuel continue à synchroniser 30 jours. Pour étendre la période, réinstalle le raccourci depuis Gérer la connexion.</p>}
      {status.catalog.length===0&&<p>Ouvre le raccourci pour détecter tes agendas.</p>}
      <div className={ui.multiList}>
      {status.catalog.map(name=>{const c=status.calendars.find(x=>x.name===name);return <label key={name} className={ui.multiItem}><span className={ui.multiColor} style={{background:c?.color||'#5e7783'}}/><span className={ui.multiName}><strong>{name}</strong>{c&&<small>{c.count===null?'En attente':c.count+' RDV'}{c.review?' · À confirmer':c.stale?' · À actualiser':''}</small>}</span><input aria-label={name} type="checkbox" checked={selection.includes(name)} disabled={busy} onChange={e=>{setDirty(true);setSelection(old=>e.target.checked?[...old,name]:old.filter(x=>x!==name));}}/></label>;})}
      </div>
      {status.showTitles?<label className={ui.multiItem}><span className={ui.multiName}><strong>Masquer les noms des RDV</strong><small>Affiche « Occupé » dans H+ sans modifier le raccourci. Les titres restent synchronisés.</small></span><input aria-label="Masquer les noms des rendez-vous" type="checkbox" checked={status.maskTitles} disabled={busy||dirty} onChange={e=>void setTitlePreference({maskTitles:e.target.checked})}/></label>:<div className={ui.callout}><p>Les titres ne sont pas transmis. Pour afficher les noms des RDV, autorise leur synchronisation, même lorsqu’ils sont masqués dans H+.</p><button className={ui.secondary} disabled={busy||dirty} onClick={()=>void setTitlePreference({showTitles:true,maskTitles:false})}>Autoriser les titres</button></div>}
      {status.showTitles&&!status.titlesReceivedAt&&status.selected.length>0&&<p className={ui.hint}>En attente des titres. Lance le raccourci H+ Multi-agendas.</p>}
      {dirty?<button className={ui.primary} disabled={busy||pending||selection.length>20} onClick={()=>void save()}>Enregistrer mes choix</button>:pending?<button className={ui.primary} disabled>Synchronisation en cours…</button>:<a className={ui.primary} href={syncHref} onClick={startTracking}>Synchroniser maintenant ↗</a>}
      {dirty&&<button className={ui.textButton} onClick={()=>{setSelection(status.selected);setRevision(status.revision);setDirty(false);}}>Annuler les changements</button>}
      {refresh}
      {status.calendars.some(c=>c.review)&&<p className={ui.hint}>Une deuxième lecture est nécessaire dans 5 min.</p>}
      <details className={ui.details}><summary>Gérer la connexion</summary>{download}{status.showTitles&&<button className={ui.textButton} disabled={busy||dirty} onClick={()=>{if(window.confirm("Retirer l’autorisation de synchroniser les titres ? Les titres stockés seront supprimés. Les horaires restent disponibles."))void setTitlePreference({showTitles:false,maskTitles:true});}}>Ne plus transmettre les titres</button>}<button className={ui.secondary} disabled={busy||dirty} onClick={()=>void startPair()}>Réassocier mon iPhone</button><p className={ui.hint}>Génère une nouvelle clé sans effacer tes agendas. L’ancienne clé cesse de fonctionner seulement lorsque la nouvelle association réussit.</p>{instructions}<button className={ui.textButton} disabled={busy} onClick={()=>{if(window.confirm('Déconnecter la synchronisation avec H+ ? Aucun événement de ton iPhone ne sera supprimé.'))void perform(async()=>{await workspaceRequest(API,'DELETE');setDirty(false);setConsent(false);setCode('');setStatus(null);await load();onRefresh();});}}>Déconnecter mon iPhone</button></details>
    </>}
  </section>;
}
