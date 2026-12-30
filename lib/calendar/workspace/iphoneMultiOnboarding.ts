import { IPHONE_PUBLIC_ORIGIN } from './iphoneOnboarding';
export const MULTI_SHORTCUT_NAME='H+ Multi-agendas';
export const MULTI_SHORTCUT_ICLOUD='https://www.icloud.com/shortcuts/bc9c3746484040ca95435d9994bd49f3';
export const MULTI_SHORTCUT_FILE=MULTI_SHORTCUT_NAME+'.shortcut';
export const MULTI_SHORTCUT_DOWNLOAD='/shortcuts/HPlus-Multi-Agendas.shortcut?v=horizon-300';
export function hasSignedShortcutHeader(bytes:ArrayBuffer){
  if(bytes.byteLength<=64)return false;
  const header=new Uint8Array(bytes,0,4);
  return header[0]===65&&header[1]===69&&header[2]===65&&header[3]===49;
}
export function multiShortcutPrompt(origin=IPHONE_PUBLIC_ORIGIN){
  const base=origin+'/api/calendar/iphone-multi/device';
  return `Crée un NOUVEAU raccourci nommé « ${MULTI_SHORTCUT_NAME} » à partir de la logique de lecture du test Multi-agendas V2. Ne modifie ni H+ Calendar Sync, ni H+ Agenda iPhone, ni les automatisations existantes. Aucun événement ne doit être créé, modifié ou supprimé. Ne jamais afficher de données privées ni de jeton. L’utilisateur a consenti à transmettre les noms de calendriers et les plages occupées des calendriers sélectionnés  (ce modèle documentaire utilise le format sans titre ; ne remplace pas le fichier signé avec titres).
1. Association : utilise un NOUVEAU fichier privé HPlusMultiAgendas-v2.txt dans Raccourcis (iCloud Drive, dossier non partagé). Si l’entrée du raccourci est du texte commençant par hp-pair., utilise-la comme code même si un fichier existe. Sinon lis le fichier uniquement s’il existe (liste du dossier/filtre exact, sans demander un fichier). Extrais la clé token. Si aucun jeton hp-sync. valide n’existe, demande le code d’association. POST JSON vers ${base}/pair avec exactement code = code saisi. Extrais la valeur token de la réponse, vérifie son préfixe hp-sync. et enregistre uniquement {"token": jeton} dans le nouveau fichier, écrasement autorisé. Si erreur, arrête. Ne conserve ni code ni clé dans le modèle.
2. Avant de lire les calendriers, appelle GET ${base}/config avec Authorization = Bearer espace jeton. Lis horizonDays (30, 60, 90, 180 ou 300, sinon arrête). Prends la date actuelle, le début de journée et le début de journée + horizonDays jours. Formate en texte ISO yyyy-MM-dd'T'HH:mm:ssXXX (capturedAt, from, to). Recherche TOUS les événements dans Calendrier avec date de début avant to et date de fin après from, sans limite. Si accès refusé ou lecture échouée, arrête sans envoi.
3. Répète chaque événement, obtiens le détail Calendrier et convertis-le en texte (nom exact, pas les événements). Combine uniquement ces noms avec de vraies nouvelles lignes, déduplique comme dans le test V2. Si aucun événement, texte vide. POST JSON ${base}/catalog, Authorization = Bearer espace jeton, seul champ names = texte de noms uniques. Ne jamais envoyer les objets événements. La réponse contient revision (nombre) et selected (texte des noms sélectionnés, séparés par des nouvelles lignes). Si selected est vide, termine silencieusement : l’utilisateur fera son choix dans H+. Pas de choix demandé sur le téléphone. Si erreur, arrête.
4. Encadre selected par une nouvelle ligne avant et après. Répète les événements lus. Obtiens le nom exact du calendrier en texte. Si le texte selected encadré contient ce nom encadré lui aussi de nouvelles lignes, obtiens et formate les dates début et fin en ISO avec le même format. Retourne une seule ligne texte : nom|date début ISO|date fin ISO. Sinon retourne texte vide. Combine les résultats par nouvelles lignes (ignore les lignes vides) et compte les lignes non vides. Vérifie que chaque ligne contient exactement trois champs, que les deux dates sont correctement formatées. Si erreur, arrête sans envoi.
5. POST JSON ${base}/snapshot, Authorization = Bearer espace jeton. Corps JSON avec exactement horizonDays (valeur reçue à l’étape 2), revision (nombre reçu à l’étape 3), capturedAt, from, to (textes ISO), count (nombre de lignes), intervals (texte de lignes, ou texte vide), complete (booléen true). Les champs contiennent les VARIABLES réelles. En cas d’erreur de conversion ou de lecture, n’envoie rien. Aucun titre de RDV, note, lieu, invité, identifiant, événement brut ou fichier ne doit être transmis. Pas d'en-tête Vercel. Retourne seulement la valeur message ou termine silencieusement. Ne crée aucune automatisation. Le raccourci doit fonctionner sans intervention après l’association.
Attention : seuls les noms observés dans la période configurée peuvent être détectés. Ne pas choisir des calendriers homonymes (ils ne sont pas distinguables par ce raccourci). N’utilise ce modèle que sur les calendriers dont le partage des plages occupées est autorisé. Vérifie manuellement la configuration de chaque requête avant d’autoriser l’accès aux calendriers.`;
}

export function multiAutomationTimes(minutes:30|60):string[]{
 const cadence=minutes===30?30:60;
 return Array.from({length:1440/cadence},(_,i)=>String(Math.floor(i*cadence/60)).padStart(2,'0')+':'+String(i*cadence%60).padStart(2,'0'));
}
export function multiAutomationPrompt(minutes:30|60):string{
 const cadence=minutes===30?30:60;
 const times=multiAutomationTimes(cadence);
 return [
  'Configure les automatisations personnelles de cet iPhone pour synchroniser H+ toutes les '+cadence+' minutes.',
  'Utilise exclusivement le raccourci existant « '+MULTI_SHORTCUT_NAME+' », sans le modifier et sans créer de nouveau raccourci.',
  'Tous les jours, aux heures locales suivantes : '+times.join(', ')+'.',
  'Pour chaque horaire manquant, utilise le déclencheur Heure de la journée, la répétition Tous les jours et Exécuter immédiatement. Ne transmets aucune entrée au raccourci.',
  'Ne crée aucun doublon. Ne modifie pas les autres automatisations. Si la fréquence a changé, indique les anciens déclencheurs H+ redondants à désactiver manuellement.',
  'Ne demande aucune clé, ne lis ni ne modifie les rendez-vous directement. Aucun raccourci intermédiaire.',
  'Si la création des déclencheurs personnels par description n’est pas disponible, indique comment les créer manuellement dans Automatisation, sans modifier le raccourci existant. Ne prétends pas avoir créé une automatisation sans confirmation iOS.'
 ].join('\n');
}
