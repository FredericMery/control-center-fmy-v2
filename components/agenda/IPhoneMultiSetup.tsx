'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {workspaceRequest} from './workspaceClient';
import {shortcutRun} from '@/lib/calendar/workspace/iphoneOnboarding';
import {MULTI_SHORTCUT_NAME,MULTI_SHORTCUT_ICLOUD,MULTI_SHORTCUT_FILE,MULTI_SHORTCUT_DOWNLOAD,multiAutomationPrompt,multiAutomationTimes} from '@/lib/calendar/workspace/iphoneMultiOnboarding';
import ui from './IPhoneSyncSetup.module.css';
import styles from './Workspace.module.css';
import settings from './AgendaSettings.module.css';
import type { AgendaSetupObservation } from '@/lib/calendar/workspace/setupProgress';

type Status={syncMinutes?:30|60;cadenceObserved?:boolean;activeSelectedCount?:number;archivedCount?:number;hourlyObserved?:boolean;horizonDays:number;coveredDays:number|null;dynamicHorizon:boolean;connected:boolean;pairPending:boolean;catalog:string[];selected:string[];revision:number;catalogAt:string|null;lastSync:string|null;showTitles:boolean;maskTitles:boolean;titlesReceivedAt:string|null;calendars:{name:string;color?:string;count:number|null;lastCapture:string|null;review:boolean;stale:boolean}[]};
const API='/api/calendar/iphone-multi';
const date=(v:string|null)=>v?new Date(v).toLocaleString('fr-FR',{dateStyle:'short',timeStyle:'short'}):'—';
export default function IPhoneMultiSetup({onRefresh,onSetupStatus}:{onRefresh:()=>void;onSetupStatus?:(value:AgendaSetupObservation|null)=>void}){
  const [status,setStatus]=useState<Status|null>(null),[selection,setSelection]=useState<string[]>([]),[revision,setRevision]=useState<number|null>(null),[dirty,setDirty]=useState(false),[busy,setBusy]=useState(false),[consent,setConsent]=useState(false),[code,setCode]=useState(''),[expires,setExpires]=useState(''),[notice,setNotice]=useState(''),[error,setError]=useState(''),[copied,setCopied]=useState(false);
  const codeRef=useRef<HTMLTextAreaElement>(null);
  const autoPromptRef=useRef<HTMLTextAreaElement>(null);
  const [promptCopy,setPromptCopy]=useState<'idle'|'copied'|'manual'>('idle');
  const load=useCallback(async()=>{try{const s:Status=await workspaceRequest(API);setStatus(s);if(!dirty){setSelection(s.selected);setRevision(s.revision);}if(s.connected&&!s.pairPending)setCode('');setError('');}catch(e){setError(e instanceof Error?e.message:'Connexion indisponible.');}},[dirty]);
  useEffect(()=>{void load();const focus=()=>{if(document.visibilityState==='visible')void load();};const timer=window.setInterval(focus,120000);window.addEventListener('focus',focus);document.addEventListener('visibilitychange',focus);return()=>{clearInterval(timer);window.removeEventListener('focus',focus);document.removeEventListener('visibilitychange',focus);};},[load]);
  useEffect(()=>{onSetupStatus?.(status&&!error?{status,dirty}:null);},[status,dirty,error,onSetupStatus]);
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
  const cadence=status?.syncMinutes===30?30:60;
  const autoPrompt=multiAutomationPrompt(cadence);
  useEffect(()=>{setPromptCopy('idle');},[cadence]);
  const copyAutoPrompt=async()=>{
    setPromptCopy('idle');
    const el=autoPromptRef.current;
    const select=()=>{el?.focus();el?.select();el?.setSelectionRange(0,autoPrompt.length);};
    try{select();if(document.execCommand('copy')){setPromptCopy('copied');return;}}catch{}
    try{if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(autoPrompt);setPromptCopy('copied');return;}}catch{}
    select();setPromptCopy('manual');
  };
  const setCadence=(syncMinutes:30|60)=>perform(async()=>{
    if(!status||dirty)return;
    const s:Status=await workspaceRequest(API,'PATCH',{selected:status.selected,revision:status.revision,syncMinutes});
    setStatus(s);setRevision(s.revision);setNotice('Fréquence enregistrée. Copie le prompt actualisé ci-dessous.');onRefresh();
  });
  const download=<a className={ui.secondary} href={MULTI_SHORTCUT_ICLOUD} target="_blank" rel="noopener noreferrer">{status?.connected?'Réinstaller le raccourci':'Installer le raccourci'} ↗</a>;
  const refresh=<button className={ui.secondary} disabled={busy} onClick={()=>void perform(async()=>{await load();onRefresh();})}>↻ Vérifier l’état</button>;
  const instructions=<details className={ui.details}><summary>Besoin d’aide ?</summary><p>Sur la page iCloud, ajoute le raccourci dans Raccourcis. Reviens ensuite dans H+ (ferme la page iCloud si elle est encore ouverte, ou utilise le sélecteur d’apps) et poursuis la connexion. Le raccourci doit s’appeler exactement « H+ Multi-agendas ». Si son nom est différent, fais un appui long puis Renommer. Si iOS le propose, remplace l’ancienne version sans la supprimer au préalable.</p><p><strong>Si iOS bloque le partage de nombreux événements :</strong> Réglages → Apps → Raccourcis → Avancés → Autoriser le partage de grandes quantités de données. Ce réglage concerne tous les raccourcis ; active-le seulement si tu acceptes cet accès, et utilise uniquement des raccourcis de confiance. Tu peux aussi réduire la durée de synchronisation.</p><p><a href={MULTI_SHORTCUT_DOWNLOAD} download={MULTI_SHORTCUT_FILE} target="_blank" rel="noopener noreferrer">Télécharger le fichier signé si le lien iCloud ne fonctionne pas ↗</a></p><p>Si aucun agenda ne s’affiche, crée un rendez-vous test dans les prochains jours. Les agendas homonymes ne sont pas distingués.</p></details>;
  return <section id="agenda-setup-iphone" className={ui.panel} aria-label="Mes agendas iPhone">
    <div className={ui.heading}><span className={ui.calendarIcon} aria-hidden="true">▦</span><div><h2>Mes agendas iPhone</h2><p className={ui.statusLine}><span className={ui.statusDot} data-ready={!!status?.connected}/>{status?.connected?(status.pairPending?'Connecté · Réassociation en attente':'Connecté'):status?.pairPending?'Association en attente':status?'Non connecté':'Vérification…'}</p></div></div>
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
      <p className={ui.hint}>{(status.activeSelectedCount??status.selected.length)} agenda{(status.activeSelectedCount??status.selected.length)!==1?'s':''} sélectionné{(status.activeSelectedCount??status.selected.length)!==1?'s':''} · Dernière sync. {date(status.lastSync)}</p>
      {!dirty?<div className={settings.syncActions}><a className={ui.primary} href={shortcutRun(MULTI_SHORTCUT_NAME)}>Synchroniser maintenant ↗</a>{refresh}</div>:<p className={ui.hint}>Enregistre tes changements avant de synchroniser.</p>}
      <details className={settings.innerGroup}><summary className={settings.summary}><span className={settings.summaryText}><strong>Agendas à importer</strong><small>{dirty?`${selection.length} sélectionné(s) · choix non enregistré`:`${status.activeSelectedCount??status.selected.length} sélectionné(s)`}</small></span></summary><div className={settings.content}>
      {status.catalog.length===0&&<p>Ouvre le raccourci pour détecter tes agendas.</p>}
      {!!status.archivedCount&&<p className={ui.hint}>{status.archivedCount} agenda{status.archivedCount!==1?'s':''} archivé{status.archivedCount!==1?'s':''} automatiquement · réactivé si de nouveau détecté.</p>}
      <div className={ui.multiList}>
      {status.catalog.map(name=>{const c=status.calendars.find(x=>x.name===name);return <label key={name} className={ui.multiItem}><span className={ui.multiColor} style={{background:c?.color||'#5e7783'}}/><span className={ui.multiName}><strong>{name}</strong>{c&&<small>{c.count===null?'En attente':c.count+' RDV'}{c.review?' · À confirmer':c.stale?' · À actualiser':''}</small>}</span><input aria-label={name} type="checkbox" checked={selection.includes(name)} disabled={busy} onChange={e=>{setDirty(true);setSelection(old=>e.target.checked?[...old,name]:old.filter(x=>x!==name));}}/></label>;})}
      </div>
      {dirty?<button className={ui.primary} disabled={busy||selection.length>20} onClick={()=>void save()}>Enregistrer mes choix</button>:null}
      {dirty&&<button className={ui.textButton} onClick={()=>{setSelection(status.selected);setRevision(status.revision);setDirty(false);}}>Annuler les changements</button>}
      {dirty&&refresh}
      </div></details>
      <details className={settings.innerGroup}><summary className={settings.summary}><span className={settings.summaryText}><strong>Préférences d’import</strong><small>{status.horizonDays} jours · {status.showTitles?(status.maskTitles?'Noms masqués':'Noms affichés'):'Titres non transmis'}</small></span></summary><div className={settings.content}>
      <label className={ui.multiItem}><span className={ui.multiName}><strong>Durée de synchronisation</strong><small>{status.coveredDays===null?'Aucune période complète reçue':status.coveredDays+' jours reçus lors de la dernière lecture'}</small></span><select className={ui.horizonSelect} aria-label="Durée de synchronisation" value={status.horizonDays} disabled={busy||dirty} onChange={e=>void setHorizon(Number(e.target.value))}>{[30,60,90,180,300].map(days=><option key={days} value={days}>{days} jours</option>)}</select></label>
      {!status.dynamicHorizon&&status.horizonDays!==30&&<p className={ui.hint}>Le raccourci actuel continue à synchroniser 30 jours. Pour étendre la période, réinstalle le raccourci depuis Gérer la connexion.</p>}
      {status.showTitles?<label className={ui.multiItem}><span className={ui.multiName}><strong>Masquer les noms des RDV</strong><small>Affiche « Occupé » dans H+ sans modifier le raccourci. Les titres restent synchronisés.</small></span><input aria-label="Masquer les noms des rendez-vous" type="checkbox" checked={status.maskTitles} disabled={busy||dirty} onChange={e=>void setTitlePreference({maskTitles:e.target.checked})}/></label>:<div className={ui.callout}><p>Les titres ne sont pas transmis. Pour afficher les noms des RDV, autorise leur synchronisation, même lorsqu’ils sont masqués dans H+.</p><button className={ui.secondary} disabled={busy||dirty} onClick={()=>void setTitlePreference({showTitles:true,maskTitles:false})}>Autoriser les titres</button></div>}
      {status.showTitles&&!status.titlesReceivedAt&&(status.activeSelectedCount??status.selected.length)>0&&<p className={ui.hint}>En attente des titres. Lance le raccourci H+ Multi-agendas.</p>}
      </div></details>
      <details id="agenda-setup-auto" className={settings.innerGroup}><summary className={settings.summary}><span className={settings.summaryText}><strong>Synchronisation automatique</strong><small>Toutes les {cadence} min · {status.cadenceObserved?'cadence observée':'à confirmer'}</small></span></summary><div className={settings.content}>
        <label className={ui.multiItem}><span className={ui.multiName}><strong>1. Choisir la fréquence</strong><small>La consigne se met à jour automatiquement.</small></span><select className={ui.horizonSelect} aria-label="Fréquence de synchronisation automatique" value={cadence} disabled={busy||dirty} onChange={e=>void setCadence(e.target.value==='30'?30:60)}><option value="30">30 min</option><option value="60">60 min</option></select></label>
        <div className={settings.autoPrompt}><label htmlFor="agenda-auto-prompt">2. Copier le prompt</label><textarea id="agenda-auto-prompt" ref={autoPromptRef} className={styles.input} rows={4} readOnly value={autoPrompt}/><button type="button" className={ui.primary} disabled={busy||dirty} onClick={()=>void copyAutoPrompt()}>{promptCopy==='copied'?'✓ Prompt copié':'Copier le prompt'}</button>{promptCopy==='manual'&&<small role="status">Le texte est sélectionné. Touche Copier dans le menu iPhone.</small>}</div>
        <div className={settings.autoPrompt}><strong>3. Configurer sur l’iPhone</strong><a className={ui.primary} href="shortcuts://create-automation">Créer une automatisation ↗</a><p>Colle le prompt dans le champ Apple Intelligence de la nouvelle automatisation, s’il est proposé.</p><a className={ui.textButton} href="shortcuts://">Si l’écran ne s’ouvre pas : ouvrir Raccourcis</a></div>
        <p className={ui.hint}>Si ton iPhone ne propose pas de champ Apple Intelligence pour l’automatisation, suis l’installation manuelle ci-dessous. Ne modifie pas le raccourci principal.</p>
        <details><summary>Installation manuelle · {multiAutomationTimes(cadence).length} horaires</summary><ol><li>Dans Raccourcis, touche Automatisation → + → Heure de la journée.</li><li>Choisis un horaire, Tous les jours et Exécuter immédiatement.</li><li>Sélectionne le raccourci existant « {MULTI_SHORTCUT_NAME} ».</li><li>Répète pour les horaires manquants : {multiAutomationTimes(cadence).join(' · ')}. Désactive uniquement les anciens déclencheurs H+ redondants, après vérification.</li></ol></details>
        <p role="status" className={settings.autoStatus} data-ready={!!status.cadenceObserved}>{status.cadenceObserved?'✓ Cadence observée':'En attente de confirmation des imports'} · Dernier import : {date(status.lastSync)}.</p>
        {refresh}
        <p className={ui.hint}>H+ valide la cadence lorsque les trois derniers imports correspondent à la fréquence choisie. Aucun nouveau raccourci ni nouvelle clé.</p>
      </div></details>
      {status.calendars.some(c=>c.review)&&<p className={ui.hint}>Une deuxième lecture est nécessaire dans 5 min.</p>}
      <details className={settings.innerGroup}><summary className={settings.summary}><span className={settings.summaryText}><strong>Gérer la connexion</strong><small>Réinstaller, réassocier ou déconnecter</small></span></summary><div className={settings.content}>{download}{status.showTitles&&<button className={ui.textButton} disabled={busy||dirty} onClick={()=>{if(window.confirm("Retirer l’autorisation de synchroniser les titres ? Les titres stockés seront supprimés. Les horaires restent disponibles."))void setTitlePreference({showTitles:false,maskTitles:true});}}>Ne plus transmettre les titres</button>}<button className={ui.secondary} disabled={busy||dirty} onClick={()=>void startPair()}>Réassocier mon iPhone</button><p className={ui.hint}>Génère une nouvelle clé sans effacer tes agendas. L’ancienne clé cesse de fonctionner seulement lorsque la nouvelle association réussit.</p>{instructions}<button className={ui.textButton} disabled={busy} onClick={()=>{if(window.confirm('Déconnecter la synchronisation avec H+ ? Aucun événement de ton iPhone ne sera supprimé.'))void perform(async()=>{await workspaceRequest(API,'DELETE');setDirty(false);setConsent(false);setCode('');setStatus(null);await load();onRefresh();});}}>Déconnecter mon iPhone</button></div></details>
    </>}
  </section>;
}
