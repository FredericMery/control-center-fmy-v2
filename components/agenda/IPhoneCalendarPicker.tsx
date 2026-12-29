'use client';
import {useCallback,useEffect,useState} from 'react';
import {workspaceRequest} from './workspaceClient';
import {calendarChangePrompt,receivedAfter,type IPhoneSelection,type SelectionStatus} from '@/lib/calendar/workspace/iphoneSelectionClient';
import { LEGACY_SHORTCUT_NAME,shortcutOpen,shortcutRun } from '@/lib/calendar/workspace/iphoneOnboarding';
import ui from './IPhoneSyncSetup.module.css';
import styles from './Workspace.module.css';

const API='/api/calendar/iphone-sync/selection';
const STATUS='/api/calendar/iphone-sync';
const date=(v:string)=>new Date(v).toLocaleString('fr-FR',{dateStyle:'short',timeStyle:'short'});
export default function IPhoneCalendarPicker({onSaved,shortcut=LEGACY_SHORTCUT_NAME}:{onSaved:()=>void;shortcut?:string}){
  const [saved,setSaved]=useState<IPhoneSelection|null>(null),[loaded,setLoaded]=useState(false);
  const [stage,setStage]=useState<0|1|2|3>(0),[name,setName]=useState(''),[consent,setConsent]=useState(false);
  const [after,setAfter]=useState<string|null>(null),[status,setStatus]=useState<SelectionStatus|null>(null),[launched,setLaunched]=useState(false),[confirmedReceipt,setConfirmedReceipt]=useState('');
  const [busy,setBusy]=useState(false),[checking,setChecking]=useState(false),[error,setError]=useState(''),[copied,setCopied]=useState(false),[notice,setNotice]=useState('');
  const load=useCallback(async()=>{try{const data=await workspaceRequest(API);setSaved(data.selection);setLoaded(true);setError('');}catch(e){setError(e instanceof Error?e.message:'Choix indisponible.');}},[]);
  useEffect(()=>{void load();},[load]);
  const check=useCallback(async(manual=false)=>{
    if(manual){setChecking(true);setError('');}
    try{setStatus(await workspaceRequest(STATUS));if(manual)setError('');}catch(e){if(manual)setError(e instanceof Error?e.message:'Vérification impossible.');}
    finally{if(manual)setChecking(false);}
  },[]);
  useEffect(()=>{
    if(stage!==3||!launched)return;
    const refresh=()=>{if(document.visibilityState==='visible')void check();};
    const t=window.setInterval(refresh,5000);window.addEventListener('focus',refresh);document.addEventListener('visibilitychange',refresh);
    return()=>{clearInterval(t);window.removeEventListener('focus',refresh);document.removeEventListener('visibilitychange',refresh);};
  },[stage,launched,check]);
  function start(){setName(saved?.name||'');setConsent(false);setAfter(null);setStatus(null);setLaunched(false);setConfirmedReceipt('');setError('');setNotice('');setCopied(false);setStage(1);}
  function quit(){if(stage>=2&&!window.confirm('Quitter le test ? Si tu as modifié le filtre dans Raccourcis, il reste modifié. Reviens terminer la vérification ou rétablis ton ancien calendrier.'))return;setStage(0);setError('');setNotice('');onSaved();}
  async function prepare(){setBusy(true);setError('');try{const r=await workspaceRequest(API,'POST');setAfter(r.after);setStatus(r.status);setConfirmedReceipt('');setLaunched(false);setStage(3);}catch(e){setError(e instanceof Error?e.message:'Impossible de préparer le test.');}finally{setBusy(false);}}
  const fresh=launched&&receivedAfter(status,after);
  const verified=!!(fresh&&status?.lastSync&&confirmedReceipt===status.lastSync);
  async function confirm(){
    if(!verified||busy||!status?.lastSync||!after)return;
    setBusy(true);setError('');
    try{const r=await workspaceRequest(API,'PATCH',{name,after,receipt:status.lastSync,confirmed:true});setSaved(r.selection);setStage(0);setNotice('Ton choix est enregistré. Les automatismes existants restent en place.');onSaved();}
    catch(e){setError(e instanceof Error?e.message:'Enregistrement impossible.');await check();}
    finally{setBusy(false);}
  }
  async function copy(){try{await navigator.clipboard.writeText(calendarChangePrompt(name,shortcut));setCopied(true);}catch{setError('Copie automatique indisponible. Tu peux sélectionner le texte dans la zone ci-dessous.');}}
  return <div className={ui.picker} aria-label="Paramétrer le calendrier de l’iPhone">
    {stage===0?<>
      <div className={ui.pickerSummary}><div><small>Calendrier iPhone</small><strong>{saved?.name||'À identifier'}</strong><p>{saved?'Choix confirmé le '+date(saved.confirmedAt):'Choisis le calendrier qui alimente tes disponibilités.'}</p></div><span className={ui.pickerIcon} aria-hidden="true">▦</span></div>
      {loaded?<button className={ui.primary} onClick={start}>{saved?'Changer de calendrier':'Choisir mon calendrier'} <span aria-hidden="true">→</span></button>:<button className={ui.secondary} onClick={()=>void load()}>{error?'Réessayer':'Chargement du choix…'}</button>}
    </>:<>
      <ol className={ui.steps} aria-label="Étapes du paramétrage">{['Choisir','Sélectionner','Vérifier'].map((label,i)=><li key={label} data-state={stage===i+1?'current':stage>i+1?'done':'next'} aria-current={stage===i+1?'step':undefined}><span>{stage>i+1?'✓':i+1}</span>{label}</li>)}</ol>
      {stage===1&&<div className={ui.stage}>
        <h3>Quel calendrier utiliser ?</h3>
        <p>Dans Calendrier sur ton iPhone, touche « Calendriers ». Repère le nom et le compte de l’agenda que tu souhaites utiliser.</p>
        <label className={ui.field}>Nom du calendrier<input value={name} onChange={e=>setName(e.target.value)} placeholder="Ex. Calendrier" maxLength={100} autoComplete="off"/></label>
        <p className={ui.hint}>Pour un agenda Outlook d’entreprise, choisis celui du compte professionnel, pas sa copie iCloud.</p>
        <label className={ui.consent}><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/><span>Je suis autorisé à transmettre mes plages occupées de ce calendrier.</span></label>
        <button className={ui.primary} disabled={!name.trim()||!consent} onClick={()=>{setStage(2);setError('');}}>Continuer →</button>
      </div>}
      {stage===2&&<div className={ui.stage}>
        <h3>Sélectionne « {name.trim()} »</h3>
        <p>H+ ne peut pas accéder directement à la liste locale de tes calendriers. Ouvre ton raccourci existant pour choisir le calendrier dans le sélecteur Apple.</p>
        <a className={ui.primary} href={shortcutOpen(shortcut)}>Ouvrir {shortcut} ↗</a>
        <ol className={ui.shortSteps}><li>Ouvre <strong>Modifier</strong> si nécessaire.</li><li>Repère <strong>Rechercher les événements du calendrier</strong>.</li><li>Touche le calendrier du filtre <strong>Calendrier est</strong> et choisis « {name.trim()} » dans le bon compte. Enregistre.</li></ol>
        <div className={ui.callout}><strong>Ne change rien d’autre</strong><p>Conserve tes clés, les en-têtes HTTP, le fichier JSON, les dates, le corps de la requête et les automatismes déjà installés.</p><p>Avant de lire un agenda réel, vérifie que le champ intervals contient uniquement le texte des horaires début|fin, jamais les événements bruts. N’autorise pas l’envoi de détails de rendez-vous.</p></div>
        <details className={ui.details}><summary>Je préfère utiliser Apple Intelligence</summary><p>Copie ce prompt et colle-le dans « Décrivez une modification », sur le raccourci existant.</p><button className={ui.secondary} onClick={()=>void copy()}>{copied?'✓ Prompt copié':'Copier le prompt de modification'}</button><textarea value={calendarChangePrompt(name,shortcut)} readOnly rows={5} aria-label="Prompt de modification du calendrier"/><p className={ui.hint}>Après la génération, vérifie que les en-têtes existants et les six valeurs JSON n’ont pas été modifiés. Si Apple Intelligence a changé d’autres actions, annule cette modification.</p></details>
        <button className={ui.primary} disabled={busy} onClick={()=>void prepare()}>{busy?'Préparation…':'J’ai sélectionné mon calendrier →'}</button>
      </div>}
      {stage===3&&<div className={ui.stage}>
        <h3>Vérifions la connexion</h3><p>Lance une lecture du calendrier « {name.trim()} », puis reviens ici. Ta clé reste la même.</p>
        <a className={ui.primary} href={shortcutRun(shortcut)} onClick={()=>{setLaunched(true);setConfirmedReceipt('');setError('');}}>Tester la synchronisation ↗</a>
        <div className={ui.wait} role="status"><span className={ui.statusDot} data-ready={fresh}/>{fresh?'Nouvelle réception validée':status?.review?'Nouvelle lecture nécessaire':launched?'En attente d’une nouvelle réception':'Prêt pour le test'}
          {fresh&&status?.lastSync?<p>{status.count??0} rendez-vous lus · {date(status.lastSync)}</p>:<p>{status?.review?'Les données précédentes restent conservées. Refais un test dans au moins 5 minutes.':'Ce test ne valide pas une ancienne synchronisation.'}</p>}
        </div>
        <button className={ui.secondary} disabled={checking||busy} onClick={()=>void check(true)}>{checking?'Vérification…':'Actualiser le statut'}</button>
        {fresh?<>
          <p>Compare le nombre de rendez-vous et un créneau occupé connu des 30 prochains jours avec ton calendrier iPhone. H+ reçoit les horaires, pas l’identité du calendrier.</p>
          <label className={ui.consent}><input type="checkbox" checked={verified} onChange={e=>setConfirmedReceipt(e.target.checked?status?.lastSync||'':'')}/><span>Je confirme avoir sélectionné le bon calendrier et vérifié que les créneaux reçus correspondent.</span></label>
          <button className={ui.primary} disabled={!verified||busy} onClick={()=>void confirm()}>{busy?'Enregistrement…':'Valider mon calendrier'}</button>
        </>:<p className={ui.hint}>Si l’iPhone demande d’envoyer des événements de calendrier complets, refuse. Vérifie que le raccourci envoie uniquement des horaires au format texte.</p>}
      </div>}
      <div className={ui.nav}>{stage>1&&<button className={ui.textButton} disabled={busy} onClick={()=>{setError('');setStage(stage===3?2:1);}}>← Retour</button>}<button className={ui.textButton} disabled={busy} onClick={quit}>Quitter</button></div>
    </>}
    {error&&<div className={styles.error} role="alert">{error}</div>}{notice&&<div className={ui.info} role="status">{notice}</div>}
  </div>;
}
