import { LEGACY_SHORTCUT_NAME,UNIVERSAL_SHORTCUT_NAME,shortcutOpen,shortcutRun } from './iphoneOnboarding';
export type IPhoneSelection = { name:string; confirmedAt:string; receipt:string };
export type SelectionStatus = { connected:boolean; pairPending:boolean; lastSync:string|null; count:number|null; waiting:boolean; review:boolean; stale:boolean };
export const SHORTCUT_NAME=LEGACY_SHORTCUT_NAME;
export const OPEN_SHORTCUT=shortcutOpen(SHORTCUT_NAME);
export const RUN_SHORTCUT=shortcutRun(SHORTCUT_NAME);
export const receivedAfter=(status:SelectionStatus|null,after:string|null)=>!!(status?.connected&&!status.pairPending&&!status.waiting&&!status.review&&!status.stale&&status.lastSync&&after&&Date.parse(status.lastSync)>Date.parse(after));
export function calendarChangePrompt(name:string,shortcut=SHORTCUT_NAME){
  return `Modifie UNIQUEMENT le raccourci existant « ${shortcut} ». Dans l’action « Rechercher les événements du calendrier », remplace seulement la valeur du filtre Calendrier est par le calendrier dont le nom exact est ${JSON.stringify(name.trim())}. Demande-moi de sélectionner ce calendrier dans le sélecteur natif si nécessaire, en vérifiant le bon compte. Ne modifie aucune autre action : garde le fichier JSON, le jeton, les variables, les dates, les filtres de dates, le corps JSON, l’URL complète et les en-têtes HTTP existants (${shortcut===UNIVERSAL_SHORTCUT_NAME?'Authorization uniquement, sans ajouter de secret Vercel':'Authorization et x-vercel-protection-bypass si présent'}), sans afficher leurs valeurs. Ne recrée aucun raccourci ni aucune automatisation. Si tu ne peux pas effectuer uniquement ce changement, ne modifie rien.`;
}
