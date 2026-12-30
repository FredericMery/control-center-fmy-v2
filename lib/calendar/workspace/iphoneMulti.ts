import type { CalendarSource } from '@/lib/calendar/types';
import { db } from './serverAuth';
import { BridgeError,PAIR_MS,issueSecret,tokenId,hashSecret,matchesSecret } from './iphoneSyncModel';
import { MULTI_ADAPTER,MULTI_LABEL,multiId,initialMulti,readMulti,publicMulti,catalogNames,updateCatalog,selectMulti,receiveMulti,DEFAULT_MULTI_HORIZON } from './iphoneMultiModel';
const idFor=(uid:string)=>multiId(uid,process.env.CALENDAR_CREDENTIAL_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY||'');
async function find(id:string,uid?:string){
  let q=db.from('calendar_sources').select('*').eq('id',id).eq('provider','manual').contains('metadata',{adapter:MULTI_ADAPTER});
  if(uid)q=q.eq('user_id',uid);
  const {data,error}=await q.maybeSingle();
  if(error)throw new BridgeError('Service multi-agendas indisponible.',502);
  return data as CalendarSource|null;
}
async function cas(s:CalendarSource,values:Record<string,unknown>){
  const stamp=new Date(Math.max(Date.now(),Date.parse(s.updated_at)+1)).toISOString();
  const {data,error}=await db.from('calendar_sources').update({...values,updated_at:stamp}).eq('id',s.id).eq('user_id',s.user_id).eq('provider','manual').contains('metadata',{adapter:MULTI_ADAPTER}).eq('updated_at',s.updated_at).select('id').maybeSingle();
  if(error)throw new BridgeError('Impossible d’enregistrer le multi-agendas.',502);
  if(!data)throw new BridgeError('Modification concurrente. Relance la demande.',409);
}
export async function multiStatus(uid:string){return publicMulti(await find(idFor(uid),uid));}
export async function multiPair(uid:string,titlesConsent=false){
  const id=idFor(uid),code=issueSecret('pair',id),expiresAt=new Date(Date.now()+PAIR_MS).toISOString(),s=await find(id,uid);
  const values={refresh_token:hashSecret(code),token_expires_at:expiresAt};
  if(s)await cas(s,{...values,...(!s.is_enabled&&titlesConsent?{metadata:{...readMulti(s),showTitles:true,maskTitles:false}}:{})});
  else{
    const {error}=await db.from('calendar_sources').insert({id,user_id:uid,provider:'manual',label:MULTI_LABEL,sync_mode:'read',is_enabled:false,metadata:{...initialMulti(),showTitles:titlesConsent,maskTitles:false},...values});
    if(error)throw new BridgeError('Impossible de préparer la connexion. Réessaie.',409);
  }
  return {code,expiresAt};
}
export async function claimMulti(code:unknown){
  const s=await find(tokenId(code,'pair'));
  if(!s||!s.token_expires_at||Date.parse(s.token_expires_at)<=Date.now()||!matchesSecret(code as string,s.refresh_token))throw new BridgeError('Code d’association invalide ou expiré.',401);
  const token=issueSecret('sync',s.id);
  // Retain prior snapshots, but require a new capture before availability is verified.
  await cas(s,{access_token:hashSecret(token),refresh_token:null,token_expires_at:null,is_enabled:true,last_sync_status:'waiting',metadata:{...readMulti(s),lastCapture:undefined,lastSignature:undefined}});
  return {token,connected:true};
}
export async function changeMulti(uid:string,body:unknown){
  const s=await find(idFor(uid),uid);
  if(!s?.is_enabled||!s.access_token)throw new BridgeError('Associe ton iPhone V2.',409);
  const old=readMulti(s),meta=selectMulti(old,body);
  if(meta!==old)await cas(s,{metadata:meta,...(meta.revision!==old.revision&&(JSON.stringify(meta.selected)!==JSON.stringify(old.selected)||meta.showTitles!==old.showTitles)?{last_sync_status:'waiting'}:{})});
  return multiStatus(uid);
}
export async function disconnectMulti(uid:string){
  const s=await find(idFor(uid),uid);
  if(s)await cas(s,{access_token:null,refresh_token:null,token_expires_at:null,is_enabled:false,metadata:initialMulti(),last_sync_status:'disconnected',last_sync_at:null,last_sync_error:null});
  return {connected:false};
}
async function device(token:unknown){
  const s=await find(tokenId(token,'sync'));
  if(!s?.is_enabled||!matchesSecret(token as string,s.access_token))throw new BridgeError('Autorisation iPhone invalide ou révoquée.',401);
  return s;
}
export async function deviceConfig(token:unknown){
  const s=await device(token),a=readMulti(s);
  return {revision:a.revision,selected:a.selected.join('\n'),horizonDays:a.horizonDays??DEFAULT_MULTI_HORIZON};
}
// Only authenticated, rejected imports can change the connection status.
// Never persist the payload, credential, or raw exception; leave the last
// successful snapshots and time intact. Concurrent or obsolete requests do
// not create a spurious error.
async function markImportError(s:CalendarSource,error:unknown){
  if(error instanceof BridgeError&&[400,403,413].includes(error.status)){
    try{await cas(s,{last_sync_status:'error',last_sync_error:'Import iPhone refusé. Relance la synchronisation.'});}catch{/* Do not overwrite a concurrent successful import. */}
  }
}
export async function deviceCatalog(token:unknown,body:unknown){
  const s=await device(token),a=readMulti(s);
  let meta:ReturnType<typeof updateCatalog>;
  try{meta=updateCatalog(a,catalogNames(body));}catch(e){await markImportError(s,e);throw e;}
  await cas(s,{metadata:meta});
  return {revision:meta.revision,selected:meta.selected.join('\n'),titleMode:meta.showTitles===true?'titles-v1':'busy-only',message:'Calendriers détectés. Choisis-les dans H+.'};
}
export async function deviceSnapshot(token:unknown,body:unknown){
  const s=await device(token);
  let decision:ReturnType<typeof receiveMulti>;
  try{decision=receiveMulti(readMulti(s),body);}catch(e){await markImportError(s,e);throw e;}
  if(decision.changed)await cas(s,{metadata:decision.meta,last_sync_status:decision.accepted?'success':'review',...(decision.accepted?{last_sync_at:new Date().toISOString(),last_sync_error:null}:{})});
  return {accepted:decision.accepted,message:decision.accepted?'Agendas iPhone actualisés.':'Nouvelle lecture nécessaire dans au moins 5 minutes. Les créneaux précédents restent disponibles.'};
}
