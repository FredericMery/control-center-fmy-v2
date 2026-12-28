'use client';
import { useAuthStore } from '@/store/authStore';
import { freeSlots,overlaps,normalizePrefs,dateLabel,clock,type WorkspaceData,type WorkspacePreferences,type WorkingHours } from '@/lib/calendar/workspace/model';
import type { Intent } from '@/lib/calendar/workspace/intent';
type Bridge={postMessage:(payload:Record<string,unknown>)=>Promise<unknown>};
function bridge():Bridge|null{
  if(typeof window==='undefined')return null;
  const h=(window as unknown as {webkit?:{messageHandlers?:{hplusCalendar?:Bridge}}}).webkit?.messageHandlers?.hplusCalendar;
  return h&&typeof h.postMessage==='function'?h:null;
}
export function hasNativeCalendar(){return Boolean(bridge());}
function userKey(name:string){const uid=useAuthStore.getState().user?.id;return uid?'hplus.ios.calendar.'+uid+'.'+name:null;}
function readLocal(name:string){const key=userKey(name);if(!key)return null;try{return localStorage.getItem(key);}catch{return null;}}
function writeLocal(name:string,value:string){const key=userKey(name);if(!key)throw new Error('Connexion H+ requise.');localStorage.setItem(key,value);}
export function usesNativeCalendar(){return hasNativeCalendar()&&readLocal('mode')!=='web';}
export function setCalendarMode(mode:'native'|'web'){writeLocal('mode',mode);}
async function call<T>(payload:Record<string,unknown>):Promise<T>{
  if(!useAuthStore.getState().user?.id)throw new Error('Connexion H+ requise.');
  const handler=bridge();if(!handler)throw new Error('La connexion Calendrier iPhone nécessite H+ iOS.');
  try{return await handler.postMessage(payload) as T;}catch(e){throw new Error(typeof e==='string'?e:e instanceof Error?e.message:'Calendrier iPhone indisponible.');}
}
type NativeResult=Omit<WorkspaceData,'preferences'>&{native:NonNullable<WorkspaceData['native']>};
function withPrefs(data:NativeResult):WorkspaceData&{googleConfigured:boolean}{
  let saved:unknown={};try{saved=JSON.parse(readLocal('preferences')||'{}');}catch{/* defaults */}
  const prefs=normalizePrefs(saved);
  // Actual iOS default, refreshed each time. Do not silently fall back to another provider.
  prefs.defaultCalendar=data.native.systemDefault||'iphone-unavailable';
  prefs.ignoredForAvailability=prefs.ignoredForAvailability.filter(k=>k!==prefs.defaultCalendar);
  return {...data,preferences:prefs,googleConfigured:false};
}
export async function nativeRead(range?:{start:string;end:string}){
  return withPrefs(await call<NativeResult>({method:'read',...(range||{})}));
}
export async function authorizeNativeCalendar(){
  return withPrefs(await call<NativeResult>({method:'authorize'}));
}
export function saveNativePreferences(p:unknown,native:NativeResult){const prefs=normalizePrefs(p);prefs.defaultCalendar=native.native.systemDefault||'iphone-unavailable';prefs.ignoredForAvailability=prefs.ignoredForAvailability.filter(k=>k!==prefs.defaultCalendar);writeLocal('preferences',JSON.stringify(prefs));return {preferences:prefs};}
export async function nativeMutate(body:Record<string,unknown>){return call({method:'mutate',...body});}
export async function answerNative(prompt:string,interpret:(deviceTimezone:string)=>Promise<{intent:Intent;mode:string;workingHours:WorkingHours}>){
  const catalog=await nativeRead();
  if(!catalog.native?.authorized)return {answer:'Autorise d’abord l’accès au calendrier de l’iPhone dans les paramètres.',mode:'local',warnings:catalog.warnings,slots:[],events:[]};
  const {intent,mode,workingHours}=await interpret(catalog.timezone);
  if(intent.kind==='unknown')return {answer:'Je peux rechercher tes rendez-vous, vérifier les créneaux libres ou préparer un rendez-vous. Pour déplacer ou supprimer, ouvre sa fiche.',mode,warnings:[],slots:[],events:[]};
  // This is a local EventKit read; we never POST the events to a server.
  const data=await nativeRead({start:intent.from,end:intent.to});
  const events=data.events.filter(e=>overlaps(e.start,e.end,intent.from,intent.to));
  const warnings=data.warnings;
  if(intent.kind==='create'&&intent.start){
    const end=new Date(Date.parse(intent.start)+intent.duration*60000).toISOString();
    const conflicts=events.filter(e=>e.blocking&&!data.preferences.ignoredForAvailability.includes(e.calendarKey)&&overlaps(e.start,e.end,intent.start!,end));
    return {answer:conflicts.length?'Ce créneau chevauche '+conflicts.length+' rendez-vous. Vérifie la proposition.':'Voici le rendez-vous proposé dans le calendrier par défaut de l’iPhone.',mode,warnings,slots:[{start:intent.start,end,title:intent.title||'Rendez-vous'}],events:conflicts.slice(0,8)};
  }
  if(intent.kind==='free'){
    if(warnings.length)return {answer:'Les disponibilités ne peuvent pas être confirmées : la lecture du calendrier est incomplète.',mode,warnings,slots:[],events:[]};
    const from=new Date(Math.max(Date.parse(intent.from),Date.now())).toISOString();
    const slots=freeSlots(events,from,intent.to,data.timezone,workingHours,intent.duration,data.preferences.ignoredForAvailability,6).map(s=>({...s,title:intent.title||'Rendez-vous'}));
    return {answer:slots.length?'Voici '+slots.length+' créneaux de '+intent.duration+' minutes calculés à partir des calendriers de ton iPhone.':'Aucun créneau de '+intent.duration+' minutes trouvé dans cette période.',mode,warnings,slots,events:[]};
  }
  const q=intent.query.toLocaleLowerCase('fr');const matches=events.filter(e=>!q||[e.title,e.location,e.description].some(v=>v.toLocaleLowerCase('fr').includes(q))).sort((a,b)=>a.start.localeCompare(b.start));
  return {answer:matches.length?matches.length+' rendez-vous trouvé'+(matches.length>1?'s':'')+'. '+(intent.kind==='search'?'Dernier résultat : '+dateLabel(matches[matches.length-1].start,data.timezone)+' à '+clock(matches[matches.length-1].start,data.timezone)+'.':''):'Aucun rendez-vous trouvé dans cette période.',mode,warnings,slots:[],events:matches.slice(0,40)};
}
