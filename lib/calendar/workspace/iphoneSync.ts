import type { ShortcutVersion } from './iphoneOnboarding';
import type { CalendarSource } from '@/lib/calendar/types';
import { db } from './serverAuth';
import { BridgeError, IPHONE_ADAPTER, IPHONE_LABEL, MAX_BODY, PAIR_MS, sourceId, issueSecret, tokenId, hashSecret, matchesSecret, isIPhoneSource, publicBridge, readMeta, parseSnapshot, decideSnapshot } from './iphoneSyncModel';

const idFor=(uid:string)=>sourceId(uid,process.env.CALENDAR_CREDENTIAL_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY||'');
async function find(id:string,uid?:string){
  let q=db.from('calendar_sources').select('*').eq('id',id).eq('provider','manual').contains('metadata',{adapter:IPHONE_ADAPTER});
  if(uid)q=q.eq('user_id',uid);
  const {data,error}=await q.maybeSingle();
  if(error)throw new BridgeError('Service de synchronisation indisponible.',502);
  return data&&isIPhoneSource(data as CalendarSource)?data as CalendarSource:null;
}
async function cas(s:CalendarSource,values:Record<string,unknown>){
  const stamp=new Date(Math.max(Date.now(),Date.parse(s.updated_at)+1)).toISOString();
  const {data,error}=await db.from('calendar_sources').update({...values,updated_at:stamp}).eq('id',s.id).eq('user_id',s.user_id).eq('provider','manual').contains('metadata',{adapter:IPHONE_ADAPTER}).eq('updated_at',s.updated_at).select('id').maybeSingle();
  if(error)throw new BridgeError('Impossible d’enregistrer la synchronisation.',502);
  if(!data)throw new BridgeError('Synchronisation concurrente. Réessaie.',409);
}
export async function bridgeStatus(uid:string){return publicBridge(await find(idFor(uid),uid));}
export async function startPairing(uid:string,version:ShortcutVersion='legacy'){
  const id=idFor(uid),code=issueSecret('pair',id),issuedAt=new Date().toISOString(),expiresAt=new Date(Date.parse(issuedAt)+PAIR_MS).toISOString(),s=await find(id,uid);
  const metadata={...(s?readMeta(s):{adapter:IPHONE_ADAPTER}),pendingShortcutVersion:version==='universal-v1'?version:undefined};
  const values={refresh_token:hashSecret(code),token_expires_at:expiresAt,metadata};
  if(s)await cas(s,values);
  else{
    const {error}=await db.from('calendar_sources').insert({id,user_id:uid,provider:'manual',label:IPHONE_LABEL,sync_mode:'read',is_enabled:false,...values});
    if(error)throw new BridgeError('Impossible de préparer la connexion. Réessaie.',409);
  }
  return {code,expiresAt,issuedAt};
}
export async function acceptPairing(code:unknown){
  const id=tokenId(code,'pair'),s=await find(id);
  if(!s||!s.token_expires_at||Date.parse(s.token_expires_at)<=Date.now()||!matchesSecret(code as string,s.refresh_token))throw new BridgeError('Code d’association invalide ou expiré.',401);
  const token=issueSecret('sync',id);
  await cas(s,{access_token:hashSecret(token),refresh_token:null,token_expires_at:null,is_enabled:true,last_sync_status:'waiting',metadata:{adapter:IPHONE_ADAPTER,snapshot:readMeta(s).snapshot,shortcutVersion:readMeta(s).pendingShortcutVersion,pairedAt:new Date().toISOString()}});
  return {token,connected:true};
}
export async function disconnectBridge(uid:string){
  const s=await find(idFor(uid),uid);
  if(s)await cas(s,{is_enabled:false,access_token:null,refresh_token:null,token_expires_at:null,last_sync_at:null,last_sync_status:'disconnected',last_sync_error:null,metadata:{adapter:IPHONE_ADAPTER}});
  return {connected:false};
}
export async function receiveSnapshot(token:unknown,payload:unknown){
  const id=tokenId(token,'sync'),s=await find(id);
  if(!s||!s.is_enabled||!matchesSecret(token as string,s.access_token))throw new BridgeError('Autorisation iPhone invalide ou révoquée.',401);
  const snapshot=parseSnapshot(payload),decision=decideSnapshot(readMeta(s),snapshot);
  if(decision.changed)await cas(s,{metadata:decision.meta,last_sync_status:decision.accepted?'success':'review',...(decision.accepted?{last_sync_at:new Date().toISOString(),last_sync_error:null}:{})});
  return {accepted:decision.accepted,count:snapshot.count,blocks:snapshot.blocks.length,message:decision.accepted?'Agenda professionnel actualisé.':'Vérification nécessaire : refais une lecture dans au moins 5 minutes. Les créneaux précédents sont conservés.'};
}
export async function readBridgeBody(req:Request,max=MAX_BODY){
  const length=Number(req.headers.get('content-length'));if(length>max)throw new BridgeError('Import trop volumineux.',413);
  if(!req.body)throw new BridgeError('Données manquantes.');
  const reader=req.body.getReader(),pieces:Uint8Array[]=[];let total=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>max){await reader.cancel();throw new BridgeError('Import trop volumineux.',413);}pieces.push(value);}}
  finally{reader.releaseLock();}
  try{return JSON.parse(Buffer.concat(pieces).toString('utf8'));}
  catch{throw new BridgeError('JSON invalide.');}
}
