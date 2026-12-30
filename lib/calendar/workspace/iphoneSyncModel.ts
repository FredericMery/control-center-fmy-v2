import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { ShortcutVersion } from './iphoneOnboarding';
import type { CalendarSource } from '@/lib/calendar/types';
import { overlaps, type CalendarChoice, type WorkspaceEvent } from './model';

export const IPHONE_ADAPTER='iphone-busy-v1';
export const IPHONE_LABEL='Professionnel · iPhone';
const DAY=86400000, MAX_EVENTS=2000;
export const MAX_BODY=300000, STALE_MS=2*3600000, PAIR_MS=10*60000;
type Busy={start:string;end:string};
export type Snapshot={capturedAt:string;from:string;to:string;count:number;blocks:Busy[]};
type Review={fingerprint:string;firstAt:string;latestAt:string};
type Meta={adapter:string;snapshot?:Snapshot;review?:Review;shortcutVersion?:ShortcutVersion;pendingShortcutVersion?:ShortcutVersion;pairedAt?:string};
export class BridgeError extends Error{constructor(message:string,public status=400){super(message);}}
export function sourceId(uid:string,key:string){
  if(!key||key.length<32)throw new BridgeError('Configuration de connexion iPhone indisponible.',503);
  const hex=createHmac('sha256',key).update(IPHONE_ADAPTER+':'+uid).digest('hex');
  return hex.slice(0,8)+'-'+hex.slice(8,12)+'-5'+hex.slice(13,16)+'-a'+hex.slice(17,20)+'-'+hex.slice(20,32);
}
export function isIPhoneSource(s:CalendarSource){return s.provider==='manual'&&s.metadata?.adapter===IPHONE_ADAPTER;}
export function issueSecret(kind:'pair'|'sync',id:string){return 'hp-'+kind+'.'+id+'.'+randomBytes(32).toString('base64url');}
export function hashSecret(value:string){return createHash('sha256').update(value).digest('hex');}
export function tokenId(token:unknown,kind:'pair'|'sync'){
  if(typeof token!=='string')throw new BridgeError('Autorisation iPhone invalide ou expirée.',401);
  const m=token.match(/^hp-(pair|sync)\.([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.([A-Za-z0-9_-]{43})$/);
  if(!m||m[1]!==kind)throw new BridgeError('Autorisation iPhone invalide ou expirée.',401);
  return m[2];
}
export function matchesSecret(token:string,hash:string|null){
  return typeof hash==='string'&&/^[a-f0-9]{64}$/.test(hash)&&timingSafeEqual(Buffer.from(hash,'hex'),Buffer.from(hashSecret(token),'hex'));
}
function iso(v:unknown){
  if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(v)||!Number.isFinite(Date.parse(v)))throw new BridgeError('Date ISO 8601 avec fuseau horaire requise.');
  const [y,m,d]=v.slice(0,10).split('-').map(Number);
  const day=new Date(Date.UTC(y,m-1,d));
  if(day.getUTCFullYear()!==y||day.getUTCMonth()!==m-1||day.getUTCDate()!==d||Number(v.slice(11,13))>23||Number(v.slice(14,16))>59||Number(v.slice(17,19))>59)throw new BridgeError('Date invalide.');
  return new Date(v).toISOString();
}
function record(v:unknown):Record<string,unknown>{if(!v||typeof v!=='object'||Array.isArray(v))throw new BridgeError('Données de synchronisation invalides.');return v as Record<string,unknown>;}
export function parseSnapshot(value:unknown,now=Date.now(),limits={days:30,maxEvents:MAX_EVENTS,maxAgeMinutes:10,maxWindowDriftHours:24}):Snapshot{
  const x=record(value);
  if(Object.keys(x).some(k=>!['capturedAt','from','to','count','intervals','complete'].includes(k)))throw new BridgeError('Seuls les horaires d’occupation peuvent être importés.');
  if(x.complete!==true&&x.complete!=='true')throw new BridgeError('Lecture incomplète : aucune modification.');
  const capturedAt=iso(x.capturedAt),from=iso(x.from),to=iso(x.to);
  const at=Date.parse(capturedAt),a=Date.parse(from),b=Date.parse(to);
  if(at<now-limits.maxAgeMinutes*60000||at>now+5*60000||a>at||a<at-36*3600000||Math.abs(b-a-limits.days*DAY)>limits.maxWindowDriftHours*3600000)throw new BridgeError('La période doit couvrir les '+limits.days+' prochains jours et être fraîchement lue.');
  const count=typeof x.count==='string'&&(limits.maxEvents>9999?/^\d{1,5}$/:/^\d{1,4}$/).test(x.count)?Number(x.count):x.count;
  if(typeof count!=='number'||!Number.isInteger(count)||count<0||count>limits.maxEvents||typeof x.intervals!=='string')throw new BridgeError('Nombre ou liste de créneaux invalide.');
  const lines=x.intervals.trim()?x.intervals.trim().split(/\r?\n/):[];
  if(lines.length!==count)throw new BridgeError('Lecture incomplète : le nombre de créneaux ne correspond pas.');
  const unique=new Map<string,Busy>();
  for(const line of lines){
    const fields=line.split('|');if(fields.length!==2)throw new BridgeError('Chaque créneau doit contenir exactement deux dates.');
    const start=iso(fields[0]),end=iso(fields[1]);
    if(Date.parse(start)>=Date.parse(end)||!overlaps(start,end,from,to))throw new BridgeError('Créneau invalide ou hors période.');
    // Limit the represented occupancy to the verified date window, including ongoing events.
    const block={start:start<from?from:start,end:end>to?to:end};
    unique.set(block.start+'|'+block.end,block);
  }
  return {capturedAt,from,to,count,blocks:[...unique.values()].sort((a,b)=>a.start.localeCompare(b.start)||a.end.localeCompare(b.end))};
}
export function readMeta(s:CalendarSource):Meta{
  const v=s.metadata as unknown as Meta;
  return {adapter:IPHONE_ADAPTER,snapshot:v.snapshot,review:v.review,shortcutVersion:v.shortcutVersion==='universal-v1'?'universal-v1':undefined,pendingShortcutVersion:v.pendingShortcutVersion==='universal-v1'?'universal-v1':undefined,pairedAt:v.pairedAt};
}
const fingerprint=(s:Snapshot)=>hashSecret(JSON.stringify([s.from,s.to,s.blocks]));
export function decideSnapshot(meta:Meta,next:Snapshot){
  const prev=meta.snapshot,review=meta.review;
  const last=review?.latestAt||prev?.capturedAt;
  if(last&&next.capturedAt<last)throw new BridgeError('Import plus ancien ignoré.',409);
  if(last===next.capturedAt){
    if(review&&review.fingerprint===fingerprint(next))return {accepted:false,changed:false,meta};
    if(!review&&prev&&fingerprint(prev)===fingerprint(next)&&prev.count===next.count)return {accepted:true,changed:false,meta};
    throw new BridgeError('Import déjà reçu avec des données différentes.',409);
  }
  const intersectionStart=prev&&prev.from>next.from?prev.from:next.from,intersectionEnd=prev&&prev.to<next.to?prev.to:next.to;
  const within=(b:Busy)=>overlaps(b.start,b.end,intersectionStart,intersectionEnd);
  const before=prev?.blocks.filter(within).length||0,after=next.blocks.filter(within).length;
  // Empty first imports and unusually large drops require a second independent read.
  const risky=(!prev&&next.count===0)||(before>0&&after===0)||(before-after>=4&&after*2<before);
  if(risky){
    const sig=fingerprint(next);
    if(!review||review.fingerprint!==sig||Date.parse(next.capturedAt)-Date.parse(review.firstAt)<5*60000){
      return {accepted:false,changed:true,meta:{...meta,adapter:IPHONE_ADAPTER,snapshot:prev,review:{fingerprint:sig,firstAt:review?.fingerprint===sig?review.firstAt:next.capturedAt,latestAt:next.capturedAt}} as Meta};
    }
  }
  return {accepted:true,changed:true,meta:{...meta,adapter:IPHONE_ADAPTER,snapshot:next,review:undefined} as Meta};
}
export function bridgeCalendar(s:CalendarSource):CalendarChoice{
  return {key:'iphone:'+s.id,sourceId:s.id,calendarId:null,provider:'iphone',label:IPHONE_LABEL,writable:false,primary:false,color:'#84ACDF'};
}
export function bridgeView(s:CalendarSource,range:{start:string;end:string},now=Date.now()){
  const cal=bridgeCalendar(s),meta=readMeta(s),snapshot=meta.snapshot,warnings:string[]=[];
  if(!snapshot)warnings.push('Agenda professionnel iPhone : première synchronisation à valider.');
  else{
    if(now-Date.parse(snapshot.capturedAt)>STALE_MS)warnings.push('Agenda professionnel iPhone : dernière lecture de plus de 2 heures. Synchronise ton iPhone.');
    if(Date.parse(range.start)<Date.parse(snapshot.from)||Date.parse(range.end)>Date.parse(snapshot.to))warnings.push('Agenda professionnel iPhone : la période demandée dépasse les 30 jours vérifiés.');
  }
  if(meta.review||s.last_sync_status==='waiting')warnings.push('Agenda professionnel iPhone : vérification en cours, dernière lecture valide conservée.');
  const events:WorkspaceEvent[]=(snapshot?.blocks||[]).filter(b=>overlaps(b.start,b.end,range.start,range.end)).map(b=>({
    id:cal.key+':'+hashSecret(b.start+'|'+b.end).slice(0,32),calendarKey:cal.key,remoteId:null,version:null,
    title:'Occupé Pro',start:b.start,end:b.end,allDay:false,blocking:true,location:'',description:'',editable:false,provider:'iphone'
  }));
  return {cal,events,warnings};
}
export function publicBridge(s:CalendarSource|null,now=Date.now()){
  const meta=s?readMeta(s):null,snapshot=meta?.snapshot;
  return {shortcutVersion:meta?.shortcutVersion||'legacy',pairedAt:meta?.pairedAt||null,connected:Boolean(s?.is_enabled&&s.access_token),pairPending:Boolean(s?.refresh_token&&s.token_expires_at&&Date.parse(s.token_expires_at)>now),lastSync:s?.last_sync_at||null,count:snapshot?.count??null,blocks:snapshot?.blocks.length??null,from:snapshot?.from||null,to:snapshot?.to||null,review:Boolean(meta?.review),waiting:s?.last_sync_status==='waiting',stale:Boolean(snapshot&&now-Date.parse(snapshot.capturedAt)>STALE_MS)};
}
