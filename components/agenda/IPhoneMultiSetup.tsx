'use client';
import {useCallback,useEffect,useRef,useState,type MouseEvent} from 'react';
import {workspaceRequest} from './workspaceClient';
import {shortcutRun} from '@/lib/calendar/workspace/iphoneOnboarding';
import {MULTI_SHORTCUT_NAME,MULTI_SHORTCUT_FILE,MULTI_SHORTCUT_DOWNLOAD,hasSignedShortcutHeader} from '@/lib/calendar/workspace/iphoneMultiOnboarding';
import ui from './IPhoneSyncSetup.module.css';
import styles from './Workspace.module.css';

type Status={connected:boolean;pairPending:boolean;catalog:string[];selected:string[];revision:number;catalogAt:string|null;lastSync:string|null;showTitles:boolean;maskTitles:boolean;titlesReceivedAt:string|null;calendars:{name:string;color?:string;count:number|null;lastCapture:string|null;review:boolean;stale:boolean}[]};
const API='/api/calendar/iphone-multi';
const date=(v:string|null)=>v?new Date(v).toLocaleString('fr-FR',{dateStyle:'short',timeStyle:'short'}):'—';
export default function IPhoneMultiSetup({onRefresh}:{onRefresh:()=>void}){
  const [status,setStatus]=useState<Status|null>(null),[selection,setSelection]=useState<string[]>([]),[revision,setRevision]=useState<number|null>(null),[dirty,setDirty]=useState(false),[busy,setBusy]=useState(false),[consent,setConsent]=useState(false),[code,setCode]=useState(''),[expires,setExpires]=useState(''),[notice,setNotice]=useState(''),[error,setError]=useState(''),[copied,setCopied]=useState(false);
  const codeRef=useRef<HTMLTextAreaElement>(null);
  const shortcutFile=useRef<File|null>(null);
  // Prepare the public signed asset before the tap: Web Share requires user activation.
  useEffect(()=>{
    const standalone=window.matchMedia('(display-mode: standalone)').matches||(navigator as Navigator&{standalone?:boolean}).standalone===true;
    if(!standalone||!navigator.share||!navigator.canShare)return;
    const controller=new AbortController();
    void (async()=>{
      try{
        const response=await fetch(MULTI_SHORTCUT_DOWNLOAD,{cache:'no-store',credentials:'omit',signal:controller.signal});
        if(!response.ok)return;
        const bytes=await response.arrayBuffer();
        if(controller.signal.aborted||!hasSignedShortcutHeader(bytes))return;
        const file=new File([bytes],MULTI_SHORTCUT_FILE,{type:'application/octet-stream'});
        if(navigator.canShare({files:[file]}))shortcutFile.current=file;
      }catch{/* Direct download remains available. */}
    })();
    return()=>{controller.abort();shortcutFile.current=null;};
  },[]);
  const downloadShortcut=(event:MouseEvent<HTMLAnchorElement>)=>{
    if(event.ctrlKey||event.metaKey||event.altKey||event.shiftKey)return;
    const file=shortcutFile.current;
    if(!file){
      setNotice('Après l’installation, reviens dans H+ via le sélecteur d’apps, sans fermer H+.');
      return; // Normal new-window navigation; never replace the current page.
    }
    event.preventDefault();
    setNotice('Enregistre le raccourci dans Fichiers, puis installe-le. Reviens ensuite dans H+.');
    try{
      void navigator.share({files:[file]}).catch(e=>{
        if(e?.name==='AbortError'){setNotice('Partage annulé. Tu peux réessayer ou utiliser le lien direct dans l’aide.');return;}
        shortcutFile.current=null;
        setNotice('Le partage de ce fichier est indisponible. Retouche le bouton pour le télécharger dans une fenêtre séparée.');
      });
    }catch{
      shortcutFile.current=null;
      setNotice('Le partage est indisponible. Retouche le bouton pour le téléchargement direct.');
    }
  };
  const load=useCallback(async()=>{try{const s:Status=await workspaceRequest(API);setStatus(s);if(!dirty){setSelection(s.selected);setRevision(s.revision);}if(s.connected&&!s.pairPending)setCode('');setError('');}catch(e){setError(e instanceof Error?e.message:'Connexion indisponible.');}},[dirty]);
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
    const s:Status=await workspaceRequest(API,'PATCH',{selected:selection,revision});
    setDirty(false);setStatus(s);setSelection(s.selected);setRevision(s.revision);setNotice('Enregistré. Lance la synchronisation pour actualiser les rendez-vous.');onRefresh();
  });
  const startPair=()=>perform(async()=>{const r=await workspaceRequest(API,'POST',{consent:true,...(!status?.connected?{titlesConsent:true}:{})});setCode(r.code);setExpires(r.expiresAt);setCopied(false);await load();});
  const setTitlePreference=(next:{showTitles?:boolean;maskTitles?:boolean})=>perform(async()=>{
    if(!status||dirty)return;
    const s:Status=await workspaceRequest(API,'PATCH',{selected:status.selected,revision:status.revision,...next});
    setStatus(s);setRevision(s.revision);setNotice(next.showTitles===true?'Autorisation enregistrée. Synchronise pour recevoir les titres.':next.showTitles===false?'Autorisation retirée. Les titres stockés ont été supprimés.':next.maskTitles?'Noms masqués.':'Noms affichés.');onRefresh();
  });
  const download=<a className={ui.secondary} href={MULTI_SHORTCUT_DOWNLOAD} target="_blank" rel="noopener noreferrer" onClick={downloadShortcut}>↓ {status?.connected?'Retélécharger le raccourci':'Télécharger le raccourci'}</a>;
  const refresh=<button className={ui.secondary} disabled={busy} onClick={()=>void perform(async()=>{await load();onRefresh();})}>↻ Actualiser</button>;
  const instructions=<details className={ui.details}><summary>Besoin d’aide ?</summary><p>Sur iPhone, si le menu de partage s’ouvre, choisis Enregistrer dans Fichiers. Ouvre ensuite le fichier téléchargé et ajoute-le dans Raccourcis. Reviens dans H+ via le sélecteur d’apps, sans le fermer. Le raccourci doit s’appeler exactement « H+ Multi-agendas ». Si son nom est différent, fais un appui long puis Renommer. Si iOS le propose, remplace l’ancienne version sans la supprimer au préalable.</p><p><a href={MULTI_SHORTCUT_DOWNLOAD} target="_blank" rel="noopener noreferrer">Téléchargement direct dans une autre fenêtre ↗</a></p><p>Si aucun agenda ne s’affiche, crée un rendez-vous test dans les 30 prochains jours. Les agendas homonymes ne sont pas distingués.</p></details>;
  return <section className={ui.panel} aria-label="Mes agendas iPhone">
    <div className={ui.heading}><span className={ui.calendarIcon} aria-hidden="true">▦</span><div><h2>Mes agendas iPhone</h2><p className={ui.statusLine}><span className={ui.statusDot} data-ready={!!status?.connected}/>{status?.connected?(status.pairPending?'Connecté · Réassociation en attente':'Connecté'):status?.pairPending?'Association en attente':status?'Non connecté':'Vérification…'}</p></div></div>
    {error&&<div role="alert" className={styles.error}>{error}</div>}{notice&&<div role="status" className={ui.info}>{notice}</div>}
    {!status&&refresh}
    {status&&!status.connected&&!code&&<>
      {download}
      <label className={ui.consent}><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/><span>J’autorise la synchronisation des noms, horaires et titres des rendez-vous de mes agendas sélectionnés, même si les titres sont masqués dans H+.</span></label>
      <button className={ui.primary} disabled={!consent||busy} onClick={()=>void startPair()}>Connecter mon iPhone →</button>
      {instructions}
    </>}
    {code&&<div className={ui.callout}><strong>{status?.connected?'Réassocier mon iPhone':'Ta clé de connexion'}</strong><p>Copie la clé puis ouvre Raccourcis. Colle-la lorsque le raccourci la demande. Valable jusqu’à {date(expires)}. Ne la partage pas.</p><textarea ref={codeRef} className={styles.input} readOnly rows={2} value={code} aria-label="Clé d’association iPhone" onClick={selectCode}/><button className={ui.secondary} onClick={()=>void copyCode()}>{copied?'✓ Clé copiée':'Copier la clé'}</button><a className={ui.primary} href={shortcutRun(MULTI_SHORTCUT_NAME,true)}>Ouvrir Raccourcis ↗</a>{refresh}<button className={ui.textButton} disabled={busy} onClick={()=>void startPair()}>Générer une nouvelle clé</button><button className={ui.textButton} onClick={()=>{setCode('');setCopied(false);}}>Retour</button></div>}
    {status?.connected&&!code&&<>
      <p className={ui.hint}>{status.selected.length} agenda{status.selected.length!==1?'s':''} sélectionné{status.selected.length!==1?'s':''} · Dernière sync. {date(status.lastSync)}</p>
      {status.catalog.length===0&&<p>Ouvre le raccourci pour détecter tes agendas.</p>}
      <div className={ui.multiList}>
      {status.catalog.map(name=>{const c=status.calendars.find(x=>x.name===name);return <label key={name} className={ui.multiItem}><span className={ui.multiColor} style={{background:c?.color||'#5e7783'}}/><span className={ui.multiName}><strong>{name}</strong>{c&&<small>{c.count===null?'En attente':c.count+' RDV'}{c.review?' · À confirmer':c.stale?' · À actualiser':''}</small>}</span><input aria-label={name} type="checkbox" checked={selection.includes(name)} disabled={busy} onChange={e=>{setDirty(true);setSelection(old=>e.target.checked?[...old,name]:old.filter(x=>x!==name));}}/></label>;})}
      </div>
      {status.showTitles?<label className={ui.multiItem}><span className={ui.multiName}><strong>Masquer les noms des RDV</strong><small>Affiche « Occupé » dans H+ sans modifier le raccourci. Les titres restent synchronisés.</small></span><input aria-label="Masquer les noms des rendez-vous" type="checkbox" checked={status.maskTitles} disabled={busy||dirty} onChange={e=>void setTitlePreference({maskTitles:e.target.checked})}/></label>:<div className={ui.callout}><p>Les titres ne sont pas transmis. Pour afficher les noms des RDV, autorise leur synchronisation, même lorsqu’ils sont masqués dans H+.</p><button className={ui.secondary} disabled={busy||dirty} onClick={()=>void setTitlePreference({showTitles:true,maskTitles:false})}>Autoriser les titres</button></div>}
      {status.showTitles&&!status.titlesReceivedAt&&status.selected.length>0&&<p className={ui.hint}>En attente des titres. Lance le raccourci H+ Multi-agendas.</p>}
      {dirty?<button className={ui.primary} disabled={busy||selection.length>20} onClick={()=>void save()}>Enregistrer mes choix</button>:<a className={ui.primary} href={shortcutRun(MULTI_SHORTCUT_NAME)}>Synchroniser maintenant ↗</a>}
      {dirty&&<button className={ui.textButton} onClick={()=>{setSelection(status.selected);setRevision(status.revision);setDirty(false);}}>Annuler les changements</button>}
      {refresh}
      {status.calendars.some(c=>c.review)&&<p className={ui.hint}>Une deuxième lecture est nécessaire dans 5 min.</p>}
      <details className={ui.details}><summary>Gérer la connexion</summary>{download}{status.showTitles&&<button className={ui.textButton} disabled={busy||dirty} onClick={()=>{if(window.confirm("Retirer l’autorisation de synchroniser les titres ? Les titres stockés seront supprimés. Les horaires restent disponibles."))void setTitlePreference({showTitles:false,maskTitles:true});}}>Ne plus transmettre les titres</button>}<button className={ui.secondary} disabled={busy||dirty} onClick={()=>void startPair()}>Réassocier mon iPhone</button><p className={ui.hint}>Génère une nouvelle clé sans effacer tes agendas. L’ancienne clé cesse de fonctionner seulement lorsque la nouvelle association réussit.</p>{instructions}<button className={ui.textButton} disabled={busy} onClick={()=>{if(window.confirm('Déconnecter la synchronisation avec H+ ? Aucun événement de ton iPhone ne sera supprimé.'))void perform(async()=>{await workspaceRequest(API,'DELETE');setDirty(false);setConsent(false);setCode('');setStatus(null);await load();onRefresh();});}}>Déconnecter mon iPhone</button></details>
    </>}
  </section>;
}
