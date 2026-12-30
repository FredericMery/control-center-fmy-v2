'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { workspaceRequest } from './workspaceClient';
import styles from './Workspace.module.css';
import ui from './IPhoneSyncSetup.module.css';
import { IPHONE_PUBLIC_ORIGIN,LEGACY_SHORTCUT_NAME,shortcutName,shortcutRun,publicInstallLink,universalTemplatePrompt,automationPrompt,pairedForSetup,type ShortcutVersion } from '@/lib/calendar/workspace/iphoneOnboarding';
import { receivedAfter } from '@/lib/calendar/workspace/iphoneSelectionClient';
import IPhoneCalendarPicker from './IPhoneCalendarPicker';

type Status={shortcutVersion?:ShortcutVersion;pairedAt?:string|null;connected:boolean;pairPending:boolean;lastSync:string|null;count:number|null;blocks:number|null;from:string|null;to:string|null;review:boolean;waiting:boolean;stale:boolean};
function makePrompt(origin:string,source:string){
  const base=origin+'/api/calendar/iphone-sync';
  return `Crée un seul raccourci iPhone nommé H+ Calendar Sync. Il sert à lire mon agenda professionnel et à transmettre uniquement mes périodes occupées à H+. Ne crée, ne modifie et ne supprime AUCUN événement ou calendrier. Ne transfère aucun titre, notes, lieu, invité, nom de compte ni identifiant Microsoft. Aucune automatisation pour ce premier test.

1. Association : utilise un fichier de configuration HPlusCalendarSync.json dans un dossier privé accessible à Raccourcis, de préférence Sur mon iPhone si disponible, sinon mon dossier Raccourcis iCloud Drive. Ne pas demander le dossier à chaque exécution. Lis le fichier s'il existe, sans erreur bloquante s'il est absent. Si l’entrée du raccourci est un texte qui commence exactement par hp-pair., utilise ce texte comme code d’association, même si le fichier existe déjà (nouvelle association). Sinon, si le fichier est absent, demande du texte avec le message « Colle le code d’association H+ ». Si le fichier existe et qu’aucun nouveau code n’a été reçu, utilise le token enregistré et passe directement à l’étape 2. Quand un code est fourni, effectue un POST JSON à ${base}/pair avec exactement la clé code = texte saisi. Récupère la valeur token dans le dictionnaire JSON retourné. Si le token est absent ou vide, affiche une erreur et arrête le raccourci. Sinon enregistre le token dans le fichier de configuration. Ne montre jamais le token et ne le place jamais dans un lien. Pour les exécutions suivantes, récupère le token du fichier et ne redemande pas le code. Ne transmets jamais un contenu quelconque du presse-papiers : seule une entrée commençant par le préfixe du code d’association H+ peut servir à l’association. Si une nouvelle association réussit, remplace le token enregistré.
2. Prends la Date actuelle comme capturedAt, puis le début de la journée actuelle comme from et ajoute 30 jours à from pour to. Formate ces trois dates avec le format personnalisé yyyy-MM-dd'T'HH:mm:ssXXX (ISO 8601 avec décalage horaire), sans convertir le résultat en date.
3. Recherche les événements du calendrier avec ces trois filtres réunis (l'ensemble) : Calendrier est ${source||'mon calendrier professionnel à sélectionner dans le filtre'} ; Date de début est avant to (date brute) ; Date de fin est après from (date brute). Vérifie que le calendrier choisi appartient bien au compte professionnel et non à iCloud si plusieurs calendriers portent le même nom. N'active aucune limite. Ne recherche pas dans un calendrier iCloud « Pro synchronisé ». Compte les événements trouvés.
4. Répète pour chaque événement trouvé. Formate sa date de début et sa date de fin au même format yyyy-MM-dd'T'HH:mm:ssXXX. Crée un texte avec la date de début formatée, un caractère |, la date de fin formatée, sans espaces. Utilise ce texte comme dernier résultat de l'itération. Après Fin de la récurrence, combine les résultats de la répétition avec de vraies nouvelles lignes. Si le compte est 0, utilise un texte vide. Ne crée pas une variable liste manuelle.
5. Construis le corps du POST avec uniquement des valeurs simples : les dates formatées en TEXTE, le nombre calculé, le TEXTE combiné des intervalles et le booléen true. Envoie un POST JSON à ${base}/snapshot. En-tête Authorization : la chaîne « Bearer » suivie d'un espace et du token issu du fichier. Corps JSON avec exactement ces six clés : capturedAt = date actuelle formatée (texte) ; from = début de journée formaté (texte) ; to = fin de période formatée (texte) ; count = nombre d'événements trouvés (nombre) ; intervals = TEXTE combiné des horaires ou texte vide (jamais la liste d'événements, jamais les résultats bruts de la recherche) ; complete = true (booléen). Vérifie explicitement les six valeurs dans l'action Obtenir le contenu de l'URL. N'utilise jamais les événements du calendrier, leur liste, une pièce jointe ou un résultat de répétition non converti en texte comme corps ou comme valeur du POST. Aucun fichier ICS, titre, lieu, note, participant ou autre détail d'événement ne doit quitter l'iPhone. Si une étape de lecture ou de conversion échoue, arrête sans envoyer de données.
6. Pour ce premier test, après le POST vers /snapshot, ajoute « Obtenir le dictionnaire » à partir du contenu de cette URL (la réponse de /snapshot, pas celle de /pair). Ajoute ensuite une action séparée « Obtenir la valeur du dictionnaire » : obtenir la valeur de la clé message dans ce dictionnaire. Ajoute enfin « Afficher l’alerte » avec pour titre « Synchronisation H+ » et pour contenu uniquement la valeur de la clé message obtenue à l’action précédente. N’ajoute aucun bloc Si / Sinon / Terminer si pour vérifier accepted : le message du serveur indique directement le résultat. Ne montre jamais le dictionnaire entier, le code d’association ni le token. Si la requête échoue, laisse Raccourcis signaler l’erreur. Ne fais aucune suppression. N'ajoute aucun bloc d'attente et aucun autre raccourci.`;
}
const API='/api/calendar/iphone-sync';
const STEPS=['Autoriser','Installer','Vérifier'];
function formatDate(s:string|null){return s?new Date(s).toLocaleString('fr-FR',{dateStyle:'short',timeStyle:'short'}):'—';}
function statusLabel(s:Status){return s.pairPending?'Clé en attente d’association':s.review?'Vérification nécessaire':s.waiting||!s.lastSync?'Première synchronisation en attente':s.stale?'Synchronisation à actualiser':'Connecté';}

function connectionProgress(s:Status|null,issuedAt:number,expired:boolean){
  if(!s)return {title:'Vérification en cours',detail:'H+ consulte l’état de la connexion.'};
  if(s.pairPending)return {title:'Clé pas encore utilisée',detail:'H+ n’a pas encore confirmé l’association. Vérifie que tu as lancé le bon raccourci et qu’il utilise la clé copiée.'};
  if(!s.connected)return {title:expired?'Clé expirée':'iPhone non associé',detail:expired?'Crée une nouvelle clé uniquement après avoir vérifié le raccourci.':'H+ n’a reçu aucune association valide. Vérifie la dernière alerte de Raccourcis.'};
  if(s.review)return {title:'Nouvelle lecture nécessaire',detail:'H+ a besoin d’une deuxième lecture (par exemple si ton agenda est vide). Relance le raccourci au moins 5 minutes plus tard. Les anciennes données restent conservées.'};
  if(s.waiting||!s.lastSync)return {title:'iPhone associé, aucune réception validée',detail:'L’association est faite, mais aucun créneau n’a encore été accepté. Vérifie le message affiché par le raccourci.'};
  if(issuedAt&&Date.parse(s.lastSync)<issuedAt)return {title:'Aucune nouvelle réception pour ce test',detail:'Une synchronisation antérieure existe. Vérifie le résultat du raccourci actuel avant de poursuivre.'};
  if(s.stale)return {title:'Dernière réception ancienne',detail:'Les dernières données restent visibles, mais une nouvelle réception est nécessaire.'};
  return {title:'Agenda reçu',detail:(s.count??0)+' rendez-vous lus lors de la dernière réception valide.'};
}

export default function IPhoneSyncSetup({onRefresh}:{onRefresh:()=>void}){
  const [status,setStatus]=useState<Status|null>(null);
  const [step,setStep]=useState(0),[busy,setBusy]=useState(false),[checking,setChecking]=useState(false);
  const [error,setError]=useState(''),[notice,setNotice]=useState('');
  const [checkedAt,setCheckedAt]=useState(0),[checkError,setCheckError]=useState('');
  const [code,setCode]=useState(''),[expires,setExpires]=useState(''),[issuedAt,setIssuedAt]=useState(0);
  const [source,setSource]=useState(''),[consent,setConsent]=useState(false),[origin,setOrigin]=useState('');
  const [promptCopied,setPromptCopied]=useState(false),[codeCopied,setCodeCopied]=useState(false);
  const [now,setNow]=useState(Date.now());
  const [version,setVersion]=useState<ShortcutVersion>('legacy'),[confirmedReceipt,setConfirmedReceipt]=useState(''),[automationCopied,setAutomationCopied]=useState(false),[templateCopied,setTemplateCopied]=useState(false);
  const checkingRef=useRef<Promise<Status>|null>(null),refreshRef=useRef(onRefresh);
  useEffect(()=>{refreshRef.current=onRefresh;},[onRefresh]);
  const link=process.env.NEXT_PUBLIC_HPLUS_CALENDAR_SHORTCUT_URL;
  const installLink=publicInstallLink(link,origin);
  const preview=Boolean(origin&&origin!==IPHONE_PUBLIC_ORIGIN);
  const activeShortcut=shortcutName(status?.shortcutVersion);
  const setupShortcut=shortcutName(version);
  const check=useCallback(async(manual=false,refresh=manual)=>{
    // A manual check must also report a result if a background poll is already running.
    if(!manual&&checkingRef.current)return;
    if(manual){setChecking(true);setCheckError('');setError('');}
    const request=checkingRef.current||workspaceRequest(API) as Promise<Status>;
    checkingRef.current=request;
    try{const s=await request;setStatus(s);if(manual){setCheckedAt(Date.now());if(refresh)refreshRef.current();setError('');}}
    catch(e){if(manual){const msg=e instanceof Error?e.message:'Impossible de vérifier la connexion. Réessaie.';setCheckError(msg);setError(msg);setCheckedAt(Date.now());}}
    finally{if(checkingRef.current===request)checkingRef.current=null;if(manual)setChecking(false);}
  },[]);
  useEffect(()=>{setOrigin(window.location.origin);void check(true,false);},[check]);
  useEffect(()=>{
    if(step!==3)return;
    const t=window.setInterval(()=>{setNow(Date.now());if(document.visibilityState==='visible')void check();},5000);
    const focus=()=>{setNow(Date.now());if(document.visibilityState==='visible')void check();};
    document.addEventListener('visibilitychange',focus);window.addEventListener('focus',focus);
    return()=>{clearInterval(t);document.removeEventListener('visibilitychange',focus);window.removeEventListener('focus',focus);};
  },[step,check]);
  const expired=Boolean(expires&&Date.parse(expires)<=now);
  const paired=pairedForSetup(status,issuedAt,version);
  const fresh=paired&&receivedAfter(status,new Date(issuedAt).toISOString());
  const reset=()=>{setStep(0);setCode('');setExpires('');setIssuedAt(0);setCodeCopied(false);setPromptCopied(false);setConsent(false);setError('');setNotice('');setCheckedAt(0);setCheckError('');setConfirmedReceipt('');setSource('');};
  const start=()=>{reset();setVersion(status?.connected?status.shortcutVersion||'legacy':installLink?'universal-v1':'legacy');setStep(1);};
  async function validate(){
    if(!fresh||!status?.lastSync||confirmedReceipt!==status.lastSync||!source.trim()||busy)return;
    setBusy(true);setError('');
    try{
      await workspaceRequest(API+'/selection','PATCH',{name:source.trim(),after:new Date(issuedAt).toISOString(),receipt:status.lastSync,confirmed:true});
      reset();setNotice('Ton calendrier est connecté et vérifié. Tu peux maintenant activer la synchronisation automatique.');refreshRef.current();
    }catch(e){setError(e instanceof Error?e.message:'Validation impossible. Actualise le statut.');await check();}
    finally{setBusy(false);}
  }
  async function generate(){
    if(!consent||busy)return;
    setStep(3);setBusy(true);setError('');setNotice('');setCode('');setExpires('');setIssuedAt(0);setCodeCopied(false);setCheckedAt(0);setCheckError('');setConfirmedReceipt('');
    try{
      const r=await workspaceRequest(API,'POST',{shortcutVersion:version});
      if(typeof r.code!=='string'||typeof r.expiresAt!=='string'||!Number.isFinite(Date.parse(r.expiresAt)))throw new Error('Clé indisponible. Réessaie.');
      setIssuedAt(typeof r.issuedAt==='string'&&Number.isFinite(Date.parse(r.issuedAt))?Date.parse(r.issuedAt):Date.parse(r.expiresAt)-10*60*1000);setCode(r.code);setExpires(r.expiresAt);setNow(Date.now());
      setStatus(s=>s?{...s,pairPending:true}:s);
    }catch(e){setError(e instanceof Error?e.message:'Impossible de préparer la connexion.');}
    finally{setBusy(false);}
  }
  async function disconnect(){
    if(!window.confirm('Déconnecter ton iPhone de H+ ? Tes rendez-vous sur l’iPhone et iCloud ne seront pas modifiés.'))return;
    setBusy(true);setError('');
    try{await workspaceRequest(API,'DELETE');reset();setStatus(s=>s?{...s,shortcutVersion:'legacy',pairedAt:null,connected:false,pairPending:false,lastSync:null,count:null,blocks:null,from:null,to:null,review:false,waiting:false,stale:false}:s);setNotice('Agenda professionnel déconnecté de H+.');await check(true);}
    catch(e){setError(e instanceof Error?e.message:'Déconnexion impossible.');}
    finally{setBusy(false);}
  }
  async function copy(value:string,kind:'prompt'|'code'){
    try{await navigator.clipboard.writeText(value);if(kind==='prompt')setPromptCopied(true);else setCodeCopied(true);setNotice('');}
    catch{setNotice('La copie automatique est indisponible. Ouvre « Copie manuelle » et sélectionne le texte.');}
  }
  const prompt=origin?makePrompt(origin,source.trim()):'';
  const canLaunch=paired&&!fresh;
  const pending=Boolean(code&&!expired&&!canLaunch&&!fresh);
  const progress=step===3&&issuedAt&&!paired&&!status?.pairPending?{title:expired?'Clé expirée':'Association à confirmer',detail:'H+ attend une association avec la nouvelle clé. Une ancienne synchronisation ne valide pas ce test.'}:connectionProgress(status,issuedAt,expired);
  const templateTools=preview?<details className={ui.details}><summary>Préparer le raccourci universel (test)</summary><p>Crée un modèle séparé « H+ Agenda iPhone » à l’aide du prompt. Ne le lance pas avec ta connexion existante. Dans ses réglages de partage, ajoute une question d’importation pour le filtre Calendrier si Apple le permet ; aucune clé ni aucun calendrier personnel ne doit figurer dans le modèle. Puis partage-le par lien iCloud. Il vise le domaine public de H+ et devra être validé avant distribution.</p><button className={ui.secondary} onClick={async()=>{try{await navigator.clipboard.writeText(universalTemplatePrompt());setTemplateCopied(true);}catch{setError('Copie impossible. Sélectionne le texte ci-dessous.');}}}>{templateCopied?'✓ Prompt copié':'Copier le prompt du modèle universel'}</button><textarea value={universalTemplatePrompt()} readOnly rows={6} aria-label="Prompt de création du modèle universel"/><p className={ui.hint}>Aucun jeton personnel, aucun secret Vercel et aucune modification de H+ Calendar Sync.</p></details>:null;
  return <section className={ui.panel} aria-label="Connecter mon calendrier iPhone">
    <div className={ui.heading}>
      <span className={ui.calendarIcon} aria-hidden="true">▦</span>
      <div><h2>Mon calendrier iPhone</h2><p>Retrouve tes disponibilités dans H+</p></div>
    </div>
    {error&&<div className={styles.error} role="alert">{error}</div>}
    {notice&&<div className={ui.info} role="status">{notice}</div>}
    {step===0&&<>
      {status?.connected?<div className={ui.connected}>
        <div className={ui.statusLine}><span className={ui.statusDot} data-ready={Boolean(status.lastSync&&!status.stale&&!status.review&&!status.waiting)}/><strong>{statusLabel(status)}</strong></div>
        {!status.pairPending&&<IPhoneCalendarPicker shortcut={activeShortcut} onSaved={()=>void check(true)}/>}
        {status.lastSync?<div className={ui.stats}><div><strong>{status.count??0}</strong><span>Rendez-vous lus</span></div><div><strong>{formatDate(status.lastSync)}</strong><span>Dernière réception</span></div></div>:<p>Aucun créneau n’a encore été validé. Lance le raccourci pour vérifier la connexion.</p>}
        {status.to&&<p>Disponibilités prises en compte jusqu’au {formatDate(status.to)}.</p>}
        {status.review&&<div className={styles.warn}>Par sécurité, H+ conserve les dernières disponibilités connues. Relance le raccourci au moins 5 minutes après la dernière lecture.</div>}
        {(!status.lastSync||status.waiting||status.review||status.stale)&&<a className={ui.primary} href={shortcutRun(activeShortcut)}>Synchroniser maintenant <span aria-hidden="true">↗</span></a>}
        <button className={ui.secondary} disabled={checking||busy} onClick={()=>void check(true)}>{checking?'Vérification…':'Actualiser le statut'}</button>
        {checkedAt>0&&<div className={ui.info} role="status">{checkError?'Vérification impossible : '+checkError:'Vérifié à '+new Date(checkedAt).toLocaleTimeString('fr-FR')+' — '+connectionProgress(status,0,false).title}</div>}
        {status.lastSync&&!status.waiting&&!status.review&&<details className={ui.details}><summary>Activer la synchronisation automatique</summary><p>Si tu as déjà des automatismes fonctionnels, conserve-les. Sinon, copie les instructions pour Apple Intelligence dans Raccourcis. Le raccourci doit fonctionner sans intervention ni sélection à chaque exécution.</p><button className={ui.secondary} onClick={async()=>{try{await navigator.clipboard.writeText(automationPrompt(activeShortcut));setAutomationCopied(true);}catch{setError('Copie impossible. Sélectionne le texte ci-dessous.');}}}>{automationCopied?'✓ Instructions copiées':'Copier les instructions d’automatisation'}</button><details className={ui.details}><summary>Voir les instructions</summary><textarea value={automationPrompt(activeShortcut)} readOnly rows={5}/></details><p>Vérifie ensuite que les déclencheurs sont bien présents et actifs dans Automatisation, puis attends l’heure suivante sans relancer manuellement. La date de dernière réception doit avancer. Apple peut demander de confirmer les autorisations la première fois. H+ ne peut pas installer les déclencheurs à ta place.</p></details>}
        <details className={ui.details}><summary>Gérer la connexion</summary><p>Aucun événement du calendrier iPhone ou iCloud ne sera supprimé.</p><button className={ui.secondary} disabled={busy} onClick={start}>Associer à nouveau</button><button className={ui.secondary} disabled={busy} onClick={()=>void disconnect()}>Déconnecter cet agenda</button></details>
        {templateTools}
        {status.lastSync&&<details className={ui.details}><summary>J’utilise déjà un calendrier pro synchronisé</summary><p>Pour éviter les doublons, masque l’ancien calendrier iCloud professionnel et exclue-le des disponibilités seulement après avoir vérifié les créneaux reçus dans H+.</p></details>}
      </div>:<>
        <p className={ui.intro}>Choisis n’importe quel calendrier déjà disponible dans l’app Calendrier de ton iPhone : professionnel ou personnel.</p>
        <div className={ui.privacy}><span aria-hidden="true">✓</span><p>H+ est conçu pour recevoir uniquement tes plages occupées, sans titre de rendez-vous ni mot de passe de messagerie.</p></div>
        <button className={ui.primary} disabled={busy||checking||!status} onClick={start}>{checking?'Vérification…':status?.pairPending?'Reprendre la connexion':'Connecter mon calendrier'} <span aria-hidden="true">→</span></button>
        {!status&&!checking&&<button className={ui.secondary} onClick={()=>void check(true)}>Réessayer</button>}
      </>}
    </>}
    {step>0&&<>
      <ol className={ui.steps} aria-label="Progression de la connexion">
        {STEPS.map((label,i)=><li key={label} data-state={step===i+1?'current':step>i+1?'done':'next'} aria-current={step===i+1?'step':undefined}><span>{step>i+1?'✓':i+1}</span>{label}</li>)}
      </ol>
      <div className={ui.stage} key={step}>
      {step===1&&<>
        <h3>Connecte ton calendrier</h3>
        <p>Ton calendrier doit déjà apparaître dans l’app Calendrier de ton iPhone. Il peut provenir d’iCloud, d’Outlook ou d’un autre compte.</p>
        <div className={ui.privacy}><span aria-hidden="true">✓</span><p>Lecture seule : H+ ne crée, ne modifie ni ne supprime aucun rendez-vous de ce calendrier.</p></div>
        <label className={ui.consent}><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/><span>Je suis autorisé à partager les plages occupées du calendrier que je vais choisir.</span></label>
        <button className={ui.primary} disabled={!consent||!origin} onClick={()=>{setNotice('');setError('');setStep(2);}}>Continuer →</button>
      </>}
      {step===2&&<>
        <h3>Installe le raccourci</h3>
        {version==='universal-v1'&&installLink?<>
          <p>Ajoute le raccourci H+ à ton iPhone. Sélectionne le calendrier souhaité lorsque Raccourcis te le propose, puis reviens ici.</p>
          <a className={ui.primary} href={installLink} target="_blank" rel="noopener noreferrer">Installer {setupShortcut} ↗</a>
          <details className={ui.details}><summary>Le calendrier n’a pas été demandé</summary><p>Ouvre le raccourci, repère « Rechercher les événements du calendrier » et choisis le bon calendrier dans le filtre Calendrier est. Enregistre. Ne sélectionne pas « Demander à chaque fois ».</p></details>
          <button className={ui.primary} disabled={busy||!consent} onClick={()=>void generate()}>J’ai installé et choisi mon calendrier →</button>
        </>:status?.connected&&version==='legacy'?<>
          <p>Tu utilises déjà {LEGACY_SHORTCUT_NAME}. Conserve le raccourci et tes automatismes existants ; nous allons simplement renouveler son association.</p>
          <button className={ui.primary} disabled={busy||!consent} onClick={()=>void generate()}>Associer mon raccourci existant →</button>
        </>:<>
          <div className={ui.callout}><strong>Installation universelle en préparation</strong><p>Le lien Apple officiel n’est pas encore disponible sur cette adresse. Aucun utilisateur ne doit créer de clé Vercel ni modifier les requêtes.</p></div>
          {preview&&<>
            {templateTools}
            <details className={ui.details}><summary>Test privé avec l’ancien raccourci</summary><p>Uniquement pour la Preview et un raccourci déjà autorisé. Cette installation n’est pas destinée aux utilisateurs externes.</p><label className={ui.field}>Nom du calendrier de test<input value={source} onChange={e=>{setSource(e.target.value);setPromptCopied(false);}} placeholder="Ex. TEST H+" maxLength={100}/></label>
              <button className={ui.secondary} disabled={!prompt||!source.trim()} onClick={()=>void copy(prompt,'prompt')}>{promptCopied?'✓ Instructions copiées':'Copier le prompt de test'}</button><details className={ui.details}><summary>Copie manuelle</summary><textarea value={prompt} readOnly rows={5}/></details>
              <button className={ui.secondary} disabled={version!=='legacy'||busy||!consent} onClick={()=>void generate()}>Tester avec {LEGACY_SHORTCUT_NAME} déjà prêt →</button>
            </details>
          </>}
        </>}
      </>}
      {step===3&&<>
        <h3>{fresh?'Valide ton calendrier':'Associe ton iPhone à H+'}</h3>
        {!fresh&&<p>Une clé personnelle à usage unique associe le raccourci à ton compte H+. Elle expire après 10 minutes. Aucun mot de passe n’est nécessaire.</p>}
        {fresh?<div className={ui.callout}><strong>✓ Nouvelle synchronisation reçue</strong><p>{status?.count??0} rendez-vous lus · {formatDate(status?.lastSync||null)}</p><label className={ui.field}>Nom du calendrier sélectionné<input value={source} onChange={e=>{setSource(e.target.value);setConfirmedReceipt('');}} placeholder="Ex. Calendrier" maxLength={100} autoComplete="off"/></label><p>Vérifie le nombre de rendez-vous et un créneau occupé connu dans les 30 prochains jours.</p><label className={ui.consent}><input type="checkbox" checked={confirmedReceipt===status?.lastSync} onChange={e=>setConfirmedReceipt(e.target.checked?status?.lastSync||'':'')}/><span>Je confirme avoir sélectionné le bon calendrier et vérifié les créneaux reçus.</span></label><button className={ui.primary} disabled={busy||!source.trim()||confirmedReceipt!==status?.lastSync} onClick={()=>void validate()}>{busy?'Validation…':'Terminer la connexion →'}</button></div>:busy?<div className={ui.callout} role="status">Préparation de ta clé…</div>:pending?<div className={ui.callout}>
          <div className={ui.keyLabel}><strong>{codeCopied?'✓ Clé copiée':'Ta clé est prête'}</strong><small>Valable jusqu’à {formatDate(expires)}</small></div>
          <button className={codeCopied?ui.secondary:ui.primary} onClick={()=>void copy(code,'code')}>{codeCopied?'Recopier la clé':'Copier ma clé de connexion'}</button>
          <details className={ui.details}><summary>Copie manuelle</summary><textarea rows={3} value={code} readOnly autoComplete="off" spellCheck={false} aria-label="Clé de connexion à usage unique"/><button className={ui.secondary} onClick={()=>setCodeCopied(true)}>J’ai copié la clé</button></details>
        </div>:canLaunch?<div className={ui.callout}><strong>iPhone associé</strong><p>Nous attendons les créneaux de ton agenda.</p></div>:<>
          <p>{expired?'Ta clé a expiré. Tu peux en créer une nouvelle.':'La clé n’a pas encore été créée.'}</p><button className={ui.primary} disabled={!consent||busy} onClick={()=>void generate()}>Créer une nouvelle clé</button>
        </>}
        {!fresh&&(pending||canLaunch)&&<>
          <div className={ui.task}><span>→</span><div><strong>Lance le raccourci</strong><p>{canLaunch?'Autorise l’accès au calendrier si ton iPhone te le demande.':"Colle la clé copiée si l’iPhone la demande. Autorise la lecture du calendrier."}</p>
          {canLaunch||codeCopied?<a className={ui.primary} href={shortcutRun(setupShortcut,pending)}>Lancer {setupShortcut} <span aria-hidden="true">↗</span></a>:<button className={ui.primary} disabled>Lancer {setupShortcut}</button>}
          <p className={ui.hint}>Si le bouton ne s’ouvre pas, vérifie le nom exact {setupShortcut} puis ouvre-le dans Raccourcis.</p><div className={styles.warn}>Si l’iPhone affiche une demande d’envoi d’événements de calendrier vers le site, refuse pour l’instant et vérifie le corps de la requête : seuls les horaires au format texte doivent être envoyés.</div></div></div>
        </>}
        <div className={ui.wait} role="status"><span className={ui.waitDot}/>{checking?'Vérification en cours…':progress.title}<p>{checking?'H+ vérifie l’association et la dernière réception.':progress.detail}</p>{checkedAt>0&&!checking&&<p>{checkError?'Échec de la vérification : '+checkError:'Dernière vérification à '+new Date(checkedAt).toLocaleTimeString('fr-FR')}</p>}</div>
        <button className={ui.secondary} disabled={checking||busy} onClick={()=>void check(true)}>{checking?'Vérification…':'Vérifier maintenant'}</button>
        {!fresh&&canLaunch&&<button className={ui.secondary} disabled={busy||!consent} onClick={()=>void generate()}>Obtenir une nouvelle clé si nécessaire</button>}
      </>}
      </div>
      <div className={ui.nav}>{step>1&&<button className={ui.textButton} disabled={busy} onClick={()=>{setNotice('');setError('');setStep(step-1);}}>← Retour</button>}<button className={ui.textButton} disabled={busy} onClick={reset}>Quitter</button></div>
    </>}
  </section>;
}
