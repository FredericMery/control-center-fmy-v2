/** UI-only tracking. A callback is never evidence that a snapshot was accepted. */
export type SyncReceipt={
  connected:boolean;revision:number;selected:readonly string[];lastSync:string|null;catalogAt:string|null;
  lastAttempt?:string|null;calendars:readonly {review:boolean;stale:boolean}[];
};
export type SyncWatch={startedAt:number;revision:number;selectedCount:number;lastSync:string|null;catalogAt:string|null;lastAttempt:string|null};
export type SyncPhase='waiting'|'catalog'|'success'|'detected'|'review'|'changed'|'timeout'|'cancelled';
export const SYNC_WATCH_MS=6*60*1000;
const millis=(value:string|null|undefined)=>value?Date.parse(value):NaN;
function advanced(value:string|null|undefined,baseline:string|null,startedAt:number){
  const next=millis(value),before=millis(baseline);
  return Number.isFinite(next)&&(!Number.isFinite(before)||next>before)&&next>=startedAt-5000;
}
export function beginSyncWatch(s:SyncReceipt,now=Date.now()):SyncWatch{
  return {startedAt:now,revision:s.revision,selectedCount:s.selected.length,lastSync:s.lastSync,catalogAt:s.catalogAt,lastAttempt:s.lastAttempt||null};
}
export function validSyncWatch(value:unknown,now=Date.now()):value is SyncWatch{
  if(!value||typeof value!=='object')return false;
  const x=value as SyncWatch;
  return Number.isFinite(x.startedAt)&&x.startedAt<=now+5000&&now-x.startedAt<=SYNC_WATCH_MS&&Number.isInteger(x.revision)&&Number.isInteger(x.selectedCount)&&x.selectedCount>=0&&x.selectedCount<=20&&[x.lastSync,x.catalogAt,x.lastAttempt].every(v=>v===null||typeof v==='string'&&Number.isFinite(Date.parse(v)));
}
export function syncPhase(watch:SyncWatch,s:SyncReceipt|null,now=Date.now()):SyncPhase{
  if(s){
    if(!s.connected||s.revision!==watch.revision||s.selected.length!==watch.selectedCount)return 'changed';
    if(watch.selectedCount===0&&advanced(s.catalogAt,watch.catalogAt,watch.startedAt))return 'detected';
    if(watch.selectedCount>0&&advanced(s.lastSync,watch.lastSync,watch.startedAt)&&s.calendars.length===watch.selectedCount&&s.calendars.every(c=>!c.review&&!c.stale))return 'success';
    if(advanced(s.lastAttempt,watch.lastAttempt,watch.startedAt)&&s.calendars.some(c=>c.review))return 'review';
  }
  if(now-watch.startedAt>=SYNC_WATCH_MS)return 'timeout';
  return s&&advanced(s.catalogAt,watch.catalogAt,watch.startedAt)?'catalog':'waiting';
}
export const isSyncWaiting=(phase:SyncPhase)=>phase==='waiting'||phase==='catalog';
/** The approved shortcut outputs only the server's status message. Do not send clipboard input,
 * URL credentials, or error callback text. The receipt is verified using the authenticated API. */
export function syncReturnLink(name:string,origin:string){
  const url=new URL('/dashboard/agenda/connecteurs',origin);
  if(url.protocol!=='https:'&&url.hostname!=='localhost')throw new Error('Retour H+ invalide.');
  const success=new URL(url);success.hash='sync-progress';
  const cancel=new URL(url);cancel.hash='sync-cancelled';
  return 'shortcuts://x-callback-url/run-shortcut?'+new URLSearchParams({name,'x-success':success.href,'x-cancel':cancel.href}).toString().replace(/\+/g,'%20');
}
