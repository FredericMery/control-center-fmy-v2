import type { CalendarSource } from '@/lib/calendar/types';
import { BridgeError,parseSnapshot,decideSnapshot,hashSecret,sourceId,STALE_MS,isIPhoneSource,bridgeCalendar,type Snapshot } from './iphoneSyncModel';
import { overlaps,type CalendarChoice,type WorkspaceEvent,type WorkspacePreferences,type IphoneCoverage } from './model';
export const MULTI_ADAPTER='iphone-busy-v2';
export const MULTI_LABEL='Mes agendas iPhone';
const MAX_NAMES=50, MAX_SELECTED=20;
export const MULTI_HORIZONS=[30,60,90,180,300] as const;
export type MultiHorizon=typeof MULTI_HORIZONS[number];
export const DEFAULT_MULTI_HORIZON:MultiHorizon=300;
export const MAX_MULTI_BODY=2_000_000;
const MAX_MULTI_EVENTS=10_000;
function isHorizon(v:unknown):v is MultiHorizon{return typeof v==='number'&&(MULTI_HORIZONS as readonly number[]).includes(v);}
function horizon(v:unknown):MultiHorizon{if(!isHorizon(v))throw new BridgeError('Durée de synchronisation invalide.');return v;}
function configuredDays(m:MultiMeta):MultiHorizon{return isHorizon(m.horizonDays)?m.horizonDays:DEFAULT_MULTI_HORIZON;}
const COLORS=['#84ACDF','#A3CCB7','#C6A7E6','#E8B28D','#E5A8BD','#D7C77E','#8CCBCB','#A4B5E5','#B7C58A','#D5A5D1','#6698B3','#9DCB88','#E79A9A','#C8B2EB','#D8AA76','#88B9A5','#A7A4D9','#CDB58B','#B8CED7','#E2B6CC'];
type Review={fingerprint:string;firstAt:string;latestAt:string};
type NamedEvent={start:string;end:string;title:string};
type Entry={name:string;snapshot?:Snapshot;review?:Review;named?:NamedEvent[]};
type ColorSlot={name:string;slot:number};
type MissingCalendar={name:string;firstAt:string};
type ArchivedCalendar={name:string;archivedAt:string};
const ARCHIVE_CONFIRM_MS=5*60000;
const CATALOG_MAX_AGE_MS=30*60000;
export type MultiCadence=30|60;
export function configuredCadence(m:MultiMeta):MultiCadence{return m.syncMinutes===30?30:60;}
export type MultiMeta={syncMinutes?:MultiCadence;adapter:string;catalog:string[];selected:string[];revision:number;entries:Entry[];lastCapture?:string;lastSignature?:string;catalogAt?:string;showTitles?:boolean;maskTitles?:boolean;colorSlots?:ColorSlot[];titlesReceivedAt?:string;horizonDays?:MultiHorizon;dynamicHorizon?:boolean;observedCatalog?:string[];catalogProcessedAt?:string;missingCalendars?:MissingCalendar[];archivedCalendars?:ArchivedCalendar[];recentCaptures?:string[]};
export function multiId(uid:string,key:string){return sourceId(uid+'|multi-v2',key);}
export function isMultiSource(s:CalendarSource){return s.provider==='manual'&&s.metadata?.adapter===MULTI_ADAPTER;}
export const initialMulti=():MultiMeta=>({adapter:MULTI_ADAPTER,catalog:[],selected:[],revision:0,entries:[],horizonDays:DEFAULT_MULTI_HORIZON});
function obj(value:unknown,keys:string[]){if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!keys.includes(k)))throw new BridgeError('Format multi-agendas invalide.');return value as Record<string,unknown>;}
export function validName(name:unknown):string{
  if(typeof name!=='string'||!name.trim()||name.length>100||/[\u0000-\u001f\u007f|]/.test(name))throw new BridgeError('Nom de calendrier non compatible (100 caractères, sans barre verticale ni retour à la ligne).');
  return name;
}
export function catalogNames(body:unknown){const v=obj(body,['names']);if(typeof v.names!=='string'||v.names.length>100*MAX_NAMES*2)throw new BridgeError('Liste de calendriers invalide.');
  const names=[...new Set(v.names.split(/\r?\n/).filter(Boolean).map(validName))];
  if(names.length>MAX_NAMES)throw new BridgeError('Maximum 50 calendriers détectés.');
  return names;
}
export function readMulti(s:CalendarSource):MultiMeta{
  const x=s.metadata as unknown as MultiMeta;
  return {adapter:MULTI_ADAPTER,catalog:x.catalog||[],selected:x.selected||[],revision:x.revision||0,entries:x.entries||[],lastCapture:x.lastCapture,lastSignature:x.lastSignature,catalogAt:x.catalogAt,showTitles:x.showTitles===true,maskTitles:x.maskTitles===true,horizonDays:configuredDays(x),syncMinutes:configuredCadence(x),dynamicHorizon:x.dynamicHorizon===true,colorSlots:x.colorSlots,observedCatalog:x.observedCatalog,catalogProcessedAt:x.catalogProcessedAt,missingCalendars:x.missingCalendars,archivedCalendars:x.archivedCalendars,recentCaptures:x.recentCaptures,titlesReceivedAt:x.showTitles===true?x.titlesReceivedAt:undefined};
}
export function updateCatalog(meta:MultiMeta,names:string[],now=Date.now()):MultiMeta{
  const catalog=[...new Set([...meta.selected,...names,...meta.catalog])].slice(0,MAX_NAMES);
  return {...meta,catalog,observedCatalog:[...names],catalogAt:new Date(now).toISOString()};
}
export function selectMulti(meta:MultiMeta,body:unknown):MultiMeta{
  const x=obj(body,['selected','revision','showTitles','maskTitles','horizonDays','syncMinutes']);
  if(x.revision!==meta.revision)throw new BridgeError('La liste a changé. Actualise les calendriers.',409);
  if(!Array.isArray(x.selected)||x.selected.length>MAX_SELECTED)throw new BridgeError('Sélectionne au maximum 20 agendas.');
  const selected=[...new Set(x.selected.map(validName))];
  if(selected.some(n=>!meta.catalog.includes(n)))throw new BridgeError('Calendrier non détecté sur ton iPhone.');
  if(x.showTitles!==undefined&&typeof x.showTitles!=='boolean')throw new BridgeError('Autorisation des titres invalide.');
  const showTitles=x.showTitles===undefined?meta.showTitles===true:x.showTitles;
  if(x.maskTitles!==undefined&&typeof x.maskTitles!=='boolean')throw new BridgeError('Préférence de masquage invalide.');
  const maskTitles=x.maskTitles===undefined?meta.maskTitles===true:x.maskTitles;
  if(x.syncMinutes!==undefined&&x.syncMinutes!==30&&x.syncMinutes!==60)throw new BridgeError('Fréquence de synchronisation invalide.');
  const syncMinutes=x.syncMinutes===undefined?configuredCadence(meta):x.syncMinutes as MultiCadence;
  const horizonDays=x.horizonDays===undefined?configuredDays(meta):horizon(x.horizonDays);
  const changed=JSON.stringify(selected)!==JSON.stringify(meta.selected);
  const horizonChanged=horizonDays!==configuredDays(meta);
  // A display-only change must not invalidate an in-flight snapshot or mark availability stale.
  if(!changed&&!horizonChanged&&showTitles===(meta.showTitles===true))return maskTitles===(meta.maskTitles===true)&&syncMinutes===configuredCadence(meta)?meta:{...meta,maskTitles,syncMinutes};
  const existing=meta.colorSlots||meta.selected.map((name,slot)=>({name,slot}));
  const colorSlots=existing.filter(c=>selected.includes(c.name)&&Number.isInteger(c.slot)&&c.slot>=0&&c.slot<COLORS.length);
  for(const name of selected)if(!colorSlots.some(c=>c.name===name)){
    const slot=COLORS.findIndex((_,i)=>!colorSlots.some(c=>c.slot===i));colorSlots.push({name,slot});
  }
  return {...meta,selected,showTitles,maskTitles,horizonDays,syncMinutes,colorSlots,...(horizonChanged?{missingCalendars:[],observedCatalog:undefined}:{}),revision:meta.revision+1,entries:meta.entries.filter(e=>selected.includes(e.name)).map(e=>({...e,named:showTitles?e.named:undefined})),titlesReceivedAt:showTitles&&!changed?meta.titlesReceivedAt:undefined,lastCapture:undefined,lastSignature:undefined};
}
export function activeMultiNames(meta:MultiMeta){const archived=new Set((meta.archivedCalendars||[]).map(a=>a.name));return meta.selected.filter(n=>!archived.has(n));}
export function observedCadence(meta:MultiMeta,minutes:MultiCadence=configuredCadence(meta),now=Date.now()){
  const captures=(meta.recentCaptures||[]).map(Date.parse).filter(Number.isFinite).sort((a,b)=>a-b);
  if(captures.length<3||now-captures[captures.length-1]>(minutes+15)*60000)return false;
  const recent=captures.slice(-3);return recent.slice(1).every((at,i)=>at-recent[i]>=(minutes- Math.min(15,minutes/4))*60000&&at-recent[i]<=(minutes+Math.min(15,minutes/4))*60000);
}
export function observedHourly(meta:MultiMeta,now=Date.now()){return observedCadence(meta,60,now);}
function freshCatalog(meta:MultiMeta,capturedAt:string,now:number){
  const at=meta.catalogAt,observed=meta.observedCatalog;
  // Catalogue is derived from events; never treat an empty, stale or replayed catalogue as proof.
  return at&&observed&&at!==meta.catalogProcessedAt&&Math.abs(Date.parse(at)-Date.parse(capturedAt))<=CATALOG_MAX_AGE_MS&&now-Date.parse(at)<=CATALOG_MAX_AGE_MS?observed:null;
}
function confirmedMissing(meta:MultiMeta,name:string,capturedAt:string,now:number){
  const observed=freshCatalog(meta,capturedAt,now),prior=meta.missingCalendars?.find(x=>x.name===name);
  return !!observed?.length&&!observed.includes(name)&&!!prior&&Date.parse(capturedAt)-Date.parse(prior.firstAt)>=ARCHIVE_CONFIRM_MS;
}
function reconcileCatalog(meta:MultiMeta,entries:Entry[],capturedAt:string,now:number){
  const at=meta.catalogAt,observed=freshCatalog(meta,capturedAt,now);
  if(!observed)return {};
  const known=new Set(meta.catalog);
  const archived=new Map((meta.archivedCalendars||[]).filter(x=>known.has(x.name)).map(x=>[x.name,x]));
  const missing=new Map((meta.missingCalendars||[]).filter(x=>known.has(x.name)).map(x=>[x.name,x]));
  const seen=new Set([...observed,...entries.filter(e=>e.snapshot?.capturedAt===capturedAt&&e.snapshot.count>0&&!e.review).map(e=>e.name)]);
  for(const name of seen){archived.delete(name);missing.delete(name);}
  if(observed.length){
    for(const name of meta.catalog){
      if(seen.has(name)||archived.has(name))continue;
      const entry=entries.find(e=>e.name===name);
      // A current non-empty snapshot contradicts absence; retain the calendar.
      if(entry?.snapshot?.capturedAt===capturedAt&&entry.snapshot.count>0){missing.delete(name);continue;}
      const selected=meta.selected.includes(name);
      // A non-selected name contributes no occupancy: remove it from the picker
      // after a valid full import, without deleting its metadata.
      if(!selected&&entries.every(e=>!e.review)){archived.set(name,{name,archivedAt:capturedAt});missing.delete(name);continue;}
      const prior=missing.get(name);
      if(!prior){missing.set(name,{name,firstAt:capturedAt});continue;}
      const confirmedEmpty=(!selected&&entries.every(e=>!e.review))||!!entry?.snapshot&&entry.snapshot.capturedAt===capturedAt&&entry.snapshot.count===0&&!entry.review;
      if(confirmedEmpty&&Date.parse(capturedAt)-Date.parse(prior.firstAt)>=ARCHIVE_CONFIRM_MS){archived.set(name,{name,archivedAt:capturedAt});missing.delete(name);}
    }
  }else missing.clear(); // an entirely empty import cannot establish that the iPhone's calendars disappeared
  return {catalogProcessedAt:at,missingCalendars:[...missing.values()],archivedCalendars:[...archived.values()]};
}
export function receiveMulti(meta:MultiMeta,body:unknown,now=Date.now()){
  const x=obj(body,['revision','capturedAt','from','to','complete','count','intervals','format','horizonDays']);
  if(x.format!==undefined&&x.format!=='titles-v1')throw new BridgeError('Format de rendez-vous inconnu.');
  const namedFormat=x.format==='titles-v1';
  if(!(typeof x.revision==='number'||typeof x.revision==='string'&&/^\d+$/.test(x.revision))||Number(x.revision)!==meta.revision)throw new BridgeError('La sélection a changé. Relance le raccourci.',409);
  if(!meta.selected.length)throw new BridgeError('Choisis tes calendriers dans H+ avant de synchroniser.',409);
  const dynamic=x.horizonDays!==undefined;
  const days=dynamic?horizon(typeof x.horizonDays==='string'&&/^\d+$/.test(x.horizonDays)?Number(x.horizonDays):x.horizonDays):30;
  if(dynamic&&days!==configuredDays(meta))throw new BridgeError('La durée de synchronisation a changé. Relance le raccourci.',409);
  if(!dynamic&&meta.dynamicHorizon&&configuredDays(meta)!==30)throw new BridgeError('Utilise le raccourci H+ Multi-agendas mis à jour.',409);
  const maxEvents=dynamic?MAX_MULTI_EVENTS:2000;
  if(typeof x.intervals!=='string'||Buffer.byteLength(x.intervals,'utf8')>(dynamic?MAX_MULTI_BODY:300000))throw new BridgeError('Import trop volumineux. Réduis la durée ou les agendas sélectionnés.',413);
  const count=typeof x.count==='string'&&/^\d{1,5}$/.test(x.count)?Number(x.count):x.count;
  const rows=x.intervals.trim()?x.intervals.split(/\r?\n/).filter(l=>l!==''):[];
  if(typeof count!=='number'||!Number.isInteger(count)||count<0||count>maxEvents||count!==rows.length)throw new BridgeError('Nombre de créneaux incorrect.');
  const grouped=new Map(meta.selected.map(n=>[n,[] as {start:string;end:string;title:string}[]]));
  for(const row of rows){
    const fields=row.split('|');
    if(fields.length!==(namedFormat?4:3)||!grouped.has(fields[0]))throw new BridgeError('Calendrier non sélectionné ou créneau mal formé.');
    const encoded=fields[3]||'';
    if(encoded&&meta.showTitles!==true)throw new BridgeError('Partage des titres non autorisé.',403);
    if(encoded.length>6000||encoded&&!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded))throw new BridgeError('Titre de rendez-vous invalide.');
    let title='';
    if(encoded){try{title=new TextDecoder('utf-8',{fatal:true}).decode(Buffer.from(encoded,'base64')).replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,200);}catch{throw new BridgeError('Titre de rendez-vous invalide.');}}
    grouped.get(fields[0])!.push({start:fields[1],end:fields[2],title});
  }
  const parsed=meta.selected.map(name=>{
    const lines=grouped.get(name)!;
    const snapshot=parseSnapshot({capturedAt:x.capturedAt,from:x.from,to:x.to,complete:x.complete,count:lines.length,intervals:lines.map(v=>v.start+'|'+v.end).join('\n')},now,{days,maxEvents,maxAgeMinutes:dynamic?30:10,maxWindowDriftHours:dynamic?2:24});
    const named=meta.showTitles&&namedFormat?[...new Map(lines.map(v=>{
      // All input dates were validated by parseSnapshot above. Clip to the same verified window.
      const start=new Date(Math.max(Date.parse(v.start),Date.parse(snapshot.from))).toISOString();
      const end=new Date(Math.min(Date.parse(v.end),Date.parse(snapshot.to))).toISOString();
      const e={start,end,title:v.title||'Occupé'};return [JSON.stringify(e),e];
    })).values()]:undefined;
    return {name,snapshot,...(named?{named}:{})};
  });
  const capturedAt=parsed[0].snapshot.capturedAt;
  const signature=hashSecret(JSON.stringify(parsed));
  if(meta.lastCapture&&capturedAt<meta.lastCapture)throw new BridgeError('Synchronisation ancienne ignorée.',409);
  if(meta.lastCapture===capturedAt){
    if(meta.lastSignature!==signature)throw new BridgeError('Synchronisation déjà reçue avec des données différentes.',409);
    return {meta,accepted:meta.entries.every(e=>!e.review),changed:false};
  }
  const entries=parsed.map(({name,snapshot,named})=>{
    const old=meta.entries.find(e=>e.name===name);
    // Empty snapshots from the rolling horizon have different from/to fingerprints
    // every hour. Two fresh, independently absent catalogues plus verified zero
    // events are stronger evidence than identical window endpoints.
    const emptyConfirmed=snapshot.count===0&&confirmedMissing(meta,name,capturedAt,now);
    const decision=emptyConfirmed?{accepted:true,meta:{snapshot,review:undefined}}:decideSnapshot({adapter:MULTI_ADAPTER,snapshot:old?.snapshot,review:old?.review},snapshot);
    return {name,snapshot:decision.meta.snapshot,review:decision.meta.review,named:meta.showTitles?(decision.accepted?named:old?.named):undefined};
  });
  const accepted=entries.every(e=>!e.review);
  const recentCaptures=accepted?[...new Set([...(meta.recentCaptures||[]),capturedAt])].slice(-8):meta.recentCaptures;
  return {meta:{...meta,...reconcileCatalog(meta,entries,capturedAt,now),recentCaptures,entries,dynamicHorizon:meta.dynamicHorizon===true||dynamic,lastCapture:capturedAt,lastSignature:signature,titlesReceivedAt:meta.showTitles&&namedFormat&&entries.every(e=>!e.review)?capturedAt:undefined},accepted:entries.every(e=>!e.review),changed:true};
}
export function multiCalendar(s:CalendarSource,name:string):CalendarChoice{
  const meta=readMulti(s),hash=hashSecret(name),index=meta.colorSlots?.find(c=>c.name===name)?.slot??Math.max(0,meta.selected.indexOf(name))%COLORS.length;
  return {key:'iphone-v2:'+s.id+':'+hash,sourceId:s.id,calendarId:null,provider:'iphone',label:name,color:COLORS[index],writable:false,primary:false};
}
export function multiView(s:CalendarSource,range?:{start:string;end:string},now=Date.now()){
  const meta=readMulti(s),names=activeMultiNames(meta),calendars=names.map(name=>multiCalendar(s,name));
  const warnings:{key:string;message:string;kind:'coverage'|'stale'|'pending'|'error'}[]=[],events:WorkspaceEvent[]=[],coverage:IphoneCoverage[]=[];
  for(let i=0;i<calendars.length;i++){
    const c=calendars[i],e=meta.entries.find(v=>v.name===names[i]),snap=e?.snapshot;
    coverage.push({key:c.key,from:snap?.from||null,to:snap?.to||null});
    if(!range)continue;
    const warn=(kind:typeof warnings[number]['kind'],message:string)=>warnings.push({key:c.key,kind,message:c.label+' · iPhone : '+message});
    if(!snap)warn('pending','première lecture à confirmer.');
    else {
      if(now-Date.parse(snap.capturedAt)>STALE_MS)warn('stale','synchronisation ancienne (plus de 2 heures).');
      if(range.start<snap.from||range.end>snap.to)warn('coverage','période non synchronisée.');
    }
    if(s.last_sync_status==='waiting'&&snap)warn('pending','nouvelle association ou sélection à confirmer.');
    if(e?.review)warn('pending','nouvelle lecture nécessaire, créneaux précédents conservés.');
    if(s.last_sync_status==='error')warn('error','erreur de synchronisation.');
    const blocks:NamedEvent[]=meta.showTitles&&e?.named?e.named:(snap?.blocks||[]).map(b=>({...b,title:'Occupé'}));
    for(const [index,b] of blocks.entries())if(overlaps(b.start,b.end,range.start,range.end))events.push({id:c.key+':'+hashSecret(JSON.stringify([b.start,b.end,index])),calendarKey:c.key,remoteId:null,version:null,title:meta.maskTitles?'Occupé':b.title,start:b.start,end:b.end,allDay:false,blocking:true,location:'',description:'',editable:false,provider:'iphone'});
  }
  // If all selected calendars were archived, there must still be a recent complete
  // iPhone read covering the range before availability can be asserted.
  if(range&&!calendars.length&&meta.selected.length){
    const unverified=meta.selected.some(name=>{const e=meta.entries.find(v=>v.name===name),snap=e?.snapshot;return !snap||!!e.review||now-Date.parse(snap.capturedAt)>STALE_MS||range.start<snap.from||range.end>snap.to;});
    if(unverified||s.last_sync_status==='waiting'){
      const onlyCoverage=meta.selected.every(name=>{const e=meta.entries.find(v=>v.name===name),snap=e?.snapshot;return !!snap&&!e?.review&&now-Date.parse(snap.capturedAt)<=STALE_MS;})&&s.last_sync_status!=='waiting';
      warnings.push({key:'iphone-v2:'+s.id,kind:onlyCoverage?'coverage':'pending',message:onlyCoverage?'iPhone : période non synchronisée.':'iPhone : la dernière lecture complète doit être actualisée.'});
    }
  }
  return {calendars,events,warnings,coverage};
}
export function publicMulti(s:CalendarSource|null){
  const m=s?readMulti(s):initialMulti();
  const active=activeMultiNames(m),archived=new Set((m.archivedCalendars||[]).map(a=>a.name));
  const snapshots=active.map(name=>m.entries.find(e=>e.name===name)?.snapshot);
  const coveredDays=snapshots.length&&snapshots.every(Boolean)?Math.min(...snapshots.map(snap=>Math.round((Date.parse(snap!.to)-Date.parse(snap!.from))/86400000))):null;
  return {syncMinutes:configuredCadence(m),cadenceObserved:observedCadence(m),horizonDays:configuredDays(m),coveredDays,dynamicHorizon:m.dynamicHorizon===true,connected:!!(s?.is_enabled&&s.access_token),pairPending:!!(s?.refresh_token&&s.token_expires_at&&Date.parse(s.token_expires_at)>Date.now()),catalog:m.catalog.filter(n=>!archived.has(n)),selected:m.selected,activeSelectedCount:active.length,archivedCount:archived.size,hourlyObserved:observedHourly(m),revision:m.revision,showTitles:m.showTitles===true,maskTitles:m.maskTitles===true,titlesReceivedAt:m.showTitles===true?m.titlesReceivedAt||null:null,catalogAt:m.catalogAt||null,lastSync:s?.last_sync_at||null,calendars:active.map(name=>{const e=m.entries.find(x=>x.name===name);return {name,color:s?multiCalendar(s,name).color:undefined,count:e?.snapshot?.count??null,lastCapture:e?.snapshot?.capturedAt||null,review:!!e?.review,stale:s?.last_sync_status==='waiting'||!e?.snapshot||Date.now()-Date.parse(e.snapshot.capturedAt)>STALE_MS};})};
}

/** Keep compatibility for accounts still relying on a legacy bridge. Once the new
 * connection has synced and the user explicitly excluded the old calendar from
 * both display and availability, do not expose that obsolete source in the workspace.
 * No token, stored snapshot or source row is changed. */
export function workspaceLegacyBridges(sources:CalendarSource[],prefs:WorkspacePreferences){
  const migrated=sources.some(s=>isMultiSource(s)&&s.is_enabled&&!!s.access_token&&!!s.last_sync_at&&readMulti(s).selected.length>0);
  return sources.filter(isIPhoneSource).filter(s=>{
    const key=bridgeCalendar(s).key;
    return !migrated||!prefs.hidden.includes(key)||!prefs.ignoredForAvailability.includes(key);
  });
}
