'use client';
import { useEffect,useState } from 'react';
import { workspaceRequest } from './workspaceClient';
import styles from './Workspace.module.css';

type Status={connected:boolean;pairPending:boolean;lastSync:string|null;count:number|null;blocks:number|null;from:string|null;to:string|null;review:boolean;waiting:boolean;stale:boolean};
function makePrompt(origin:string,source:string){
  const base=origin+'/api/calendar/iphone-sync';
  return `Crée un seul raccourci iPhone nommé H+ Calendar Sync. Il sert à lire mon agenda professionnel et à transmettre uniquement mes périodes occupées à H+. Ne crée, ne modifie et ne supprime AUCUN événement ou calendrier. Ne transfère aucun titre, notes, lieu, invité, nom de compte ni identifiant Microsoft. Aucune automatisation pour ce premier test.

1. Association : utilise un fichier de configuration HPlusCalendarSync.json dans un dossier privé accessible à Raccourcis, de préférence Sur mon iPhone si disponible, sinon mon dossier Raccourcis iCloud Drive. Ne pas demander le dossier à chaque exécution. Lis le fichier s'il existe, sans erreur bloquante s'il est absent. Si le fichier est absent, demande du texte avec le message « Colle le code d’association H+ ». Effectue un POST JSON à ${base}/pair avec exactement la clé code = texte saisi. Récupère la valeur token dans le dictionnaire JSON retourné. Si le token est absent ou vide, affiche une erreur et arrête le raccourci. Sinon enregistre le token dans le fichier de configuration. Ne montre jamais le token et ne le place jamais dans un lien. Pour les exécutions suivantes, récupère le token du fichier et ne redemande pas le code.
2. Prends la Date actuelle comme capturedAt, puis le début de la journée actuelle comme from et ajoute 30 jours à from pour to. Formate ces trois dates avec le format personnalisé yyyy-MM-dd'T'HH:mm:ssXXX (ISO 8601 avec décalage horaire), sans convertir le résultat en date.
3. Recherche les événements du calendrier avec ces trois filtres réunis (l'ensemble) : Calendrier est ${source||'mon calendrier professionnel à sélectionner dans le filtre'} ; Date de début est avant to (date brute) ; Date de fin est après from (date brute). N'active aucune limite. Ne recherche pas dans un calendrier iCloud « Pro synchronisé ». Compte les événements trouvés.
4. Répète pour chaque événement trouvé. Formate sa date de début et sa date de fin au même format yyyy-MM-dd'T'HH:mm:ssXXX. Crée un texte avec la date de début formatée, un caractère |, la date de fin formatée, sans espaces. Utilise ce texte comme dernier résultat de l'itération. Après Fin de la récurrence, combine les résultats de la répétition avec de vraies nouvelles lignes. Si le compte est 0, utilise un texte vide. Ne crée pas une variable liste manuelle.
5. Envoie un POST JSON à ${base}/snapshot. En-tête Authorization : la chaîne « Bearer » suivie d'un espace et du token issu du fichier. Corps JSON avec exactement ces six clés : capturedAt = date actuelle formatée ; from = début de journée formaté ; to = fin de période formatée ; count = nombre d'événements trouvés ; intervals = texte combiné des horaires ou texte vide ; complete = true. Ne transmets rien d'autre. Si une étape de lecture échoue, arrête sans envoyer de photographie.
6. Si la réponse contient accepted = true, termine silencieusement. Si accepted = false ou si le serveur renvoie une erreur, affiche une notification d'erreur avec message générique sans secret. Ne fais aucune suppression. N'ajoute aucun bloc d'attente et aucun autre raccourci.`;
}
function formatDate(s:string|null){return s?new Date(s).toLocaleString('fr-FR',{dateStyle:'short',timeStyle:'short'}):'—';}
export default function IPhoneSyncSetup({onRefresh}:{onRefresh:()=>void}){
  const [status,setStatus]=useState<Status|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const [code,setCode]=useState(''),[expires,setExpires]=useState(''),[show,setShow]=useState(false),[source,setSource]=useState(''),[consent,setConsent]=useState(false),[origin,setOrigin]=useState('');
  const [now,setNow]=useState(Date.now());
  const link=process.env.NEXT_PUBLIC_HPLUS_CALENDAR_SHORTCUT_URL;
  const installLink=link&&/^https:\/\/www\.icloud\.com\/shortcuts\/[a-f0-9]+$/i.test(link)?link:null;
  async function check(refresh=false){setBusy(true);setError('');try{const s=await workspaceRequest('/api/calendar/iphone-sync');setStatus(s);if(refresh)onRefresh();}catch(e){setError(e instanceof Error?e.message:'Impossible de vérifier la connexion.');}finally{setBusy(false);}}
  useEffect(()=>{setOrigin(window.location.origin);void check();const t=window.setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(t);},[]);
  const expired=Boolean(expires&&Date.parse(expires)<=now);
  const generate=async()=>{setBusy(true);setError('');setNotice('');setCode('');try{const r=await workspaceRequest('/api/calendar/iphone-sync','POST');setCode(r.code);setExpires(r.expiresAt);setShow(true);}catch(e){setError(e instanceof Error?e.message:'Code indisponible.');}finally{setBusy(false);}};
  const disconnect=async()=>{if(!window.confirm('Déconnecter la passerelle iPhone et effacer ses copies d’occupation de H+ ? Aucun calendrier sur ton iPhone ou iCloud ne sera modifié.'))return;setBusy(true);setError('');try{await workspaceRequest('/api/calendar/iphone-sync','DELETE');setCode('');setExpires('');setShow(false);setConsent(false);setNotice('Passerelle déconnectée. Les anciens raccourcis ne peuvent plus importer.');await check(true);}catch(e){setError(e instanceof Error?e.message:'Déconnexion impossible.');}finally{setBusy(false);}};
  const copy=async(value:string,message:string)=>{try{await navigator.clipboard.writeText(value);setNotice(message);}catch{setNotice('Copie manuelle : sélectionne le texte ci-dessous.');}};
  const prompt=origin?makePrompt(origin,source):'';
  return <section className={styles.panel} aria-label="Connecter mon agenda professionnel depuis mon iPhone">
    <div><h2>Agenda pro sur iPhone</h2><p>Connecte les créneaux occupés de ton calendrier professionnel, sans créer de calendrier iCloud intermédiaire. Lecture seule dans H+.</p></div>
    {error&&<div className={styles.error} role="alert">{error}</div>}
    {notice&&<div className={styles.small} role="status">{notice}</div>}
    {status?.connected?<div className={styles.source}>
      <strong>{status.review?'Vérification en cours':status.waiting?'En attente d’une lecture iPhone':status.stale?'Synchronisation à actualiser':status.lastSync?'iPhone connecté':'En attente de la première synchronisation'}</strong>
      <p>{status.count!==null?status.count+' événement(s) lu(s) · '+status.blocks+' créneau(x) distinct(s)':'Aucune lecture validée.'}</p>
      <p>Dernière réception valide : {formatDate(status.lastSync)}</p>
      {status.to&&<p>Période couverte jusqu’au {formatDate(status.to)}</p>}
      {status.review&&<div className={styles.warn}>Une baisse importante ou une lecture vide doit être confirmée par une seconde lecture au moins 5 minutes plus tard. Les anciennes données restent visibles.</div>}
      <div className={styles.row}><button className={styles.button} disabled={busy} onClick={()=>void check(true)}>Vérifier maintenant</button><button className={styles.button} disabled={busy} onClick={()=>void disconnect()}>Déconnecter</button></div>
      <button className={styles.button} onClick={()=>setShow(v=>!v)}>Associer à nouveau</button>
    </div>:<button className={styles.primary} onClick={()=>setShow(v=>!v)}>Connecter mon agenda pro</button>}
    {show&&<div className={styles.form}>
      <h2>1. Prépare ton iPhone</h2>
      <p>Ton agenda professionnel doit déjà apparaître dans l’application Calendrier de l’iPhone. Aucun titre ni information de réunion ne sera transféré.</p>
      <label className={styles.check}><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/> Je suis autorisé à transférer mes créneaux d’occupation professionnels vers H+.</label>
      <h2>2. Installe H+ Calendar Sync</h2>
      {installLink?<a className={styles.primary} href={installLink} target="_blank" rel="noopener noreferrer">Installer le raccourci</a>:<>
        <p>Version de test : crée le raccourci une fois dans Raccourcis avec le prompt ci-dessous. Le lien d’installation universel sera ajouté après validation sur iPhone.</p>
        <label>Nom du calendrier professionnel dans Calendrier<input value={source} onChange={e=>setSource(e.target.value)} placeholder="Ex. Calendrier" maxLength={100}/></label>
        <button className={styles.button} disabled={!prompt||!consent||!source.trim()} onClick={()=>void copy(prompt,'Prompt copié. Colle-le dans Raccourcis, puis reviens ici.')}>Copier le prompt du raccourci</button>
        <details><summary className={styles.link}>Afficher le prompt</summary><textarea value={prompt} readOnly rows={8}/></details>
      </>}
      <h2>3. Associe et teste</h2>
      <p>Génère un code valable 10 minutes, copie-le, puis lance le raccourci sur l’iPhone. Le code est à usage unique ; ne le partage pas.</p>
      <button className={styles.primary} disabled={busy||!consent} onClick={()=>void generate()}>{code?'Générer un nouveau code':'Générer mon code d’association'}</button>
      {code&&!expired&&<><label>Code d’association<input value={code} readOnly autoComplete="off" spellCheck={false}/></label><p>Expire à {formatDate(expires)}</p><button className={styles.button} onClick={()=>void copy(code,'Code copié. Colle-le uniquement dans ton raccourci H+.')}>Copier le code</button></>}
      {expired&&<p>Code expiré. Génère-en un nouveau.</p>}
      <button className={styles.button} disabled={busy} onClick={()=>{setCode('');void check(true);}}>J’ai lancé le raccourci — vérifier</button>
      <p>Active les horaires automatiques seulement après le premier test réussi. Pour éviter les doublons, masque l’ancien calendrier iCloud professionnel et exclue-le des disponibilités uniquement après validation de cette passerelle.</p>
    </div>}
  </section>;
}
