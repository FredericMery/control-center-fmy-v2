import { createHmac,randomBytes,timingSafeEqual } from 'node:crypto';
import { NextRequest,NextResponse } from 'next/server';
import { db,CalendarError } from './serverAuth';
type Provider='microsoft'|'google';
const cookieName=(p:Provider)=>'agenda_oauth_'+p;
function sign(data:string){return createHmac('sha256',process.env.CALENDAR_OAUTH_STATE_SECRET||process.env.SUPABASE_SERVICE_ROLE_KEY!).update(data).digest('base64url');}
export function makeState(uid:string,provider:Provider){
  const payload=Buffer.from(JSON.stringify({uid,provider,nonce:randomBytes(24).toString('base64url'),exp:Date.now()+10*60*1000})).toString('base64url');
  return payload+'.'+sign(payload);
}
export function setStateCookie(res:NextResponse,provider:Provider,state:string){
  res.cookies.set(cookieName(provider),state,{httpOnly:true,secure:true,sameSite:'lax',path:'/api/calendar/callback/'+provider,maxAge:600});
}
export function readState(req:NextRequest,provider:Provider,state:string|null){
  if(!state||state!==req.cookies.get(cookieName(provider))?.value)throw new CalendarError('Connexion expirée, recommence depuis les paramètres.');
  const [data,signature,extra]=state.split('.');
  if(!data||!signature||extra)throw new CalendarError('Autorisation invalide.');
  const a=Buffer.from(signature),b=Buffer.from(sign(data));if(a.length!==b.length||!timingSafeEqual(a,b))throw new CalendarError('Autorisation invalide.');
  const parsed=JSON.parse(Buffer.from(data,'base64url').toString('utf8'));
  if(parsed.provider!==provider||typeof parsed.uid!=='string'||parsed.exp<Date.now())throw new CalendarError('Autorisation expirée.');
  return parsed.uid as string;
}
export function finish(req:NextRequest,provider:Provider,ok:boolean){
  const url=new URL('/dashboard/agenda/connecteurs',req.url);
  url.searchParams.set(ok?'connected':'error',ok?provider:'oauth_'+provider);
  const res=NextResponse.redirect(url);
  res.cookies.set(cookieName(provider),'',{httpOnly:true,secure:true,sameSite:'lax',path:'/api/calendar/callback/'+provider,maxAge:0});
  return res;
}
export function requireCallbackOrigin(req:NextRequest,uri:string|undefined){
  if(!uri)throw new CalendarError('Cette connexion doit être configurée par l’administrateur.',503);
  if(new URL(uri).origin!==req.nextUrl.origin)throw new CalendarError('La redirection OAuth ne correspond pas à cette Preview. Configure une URL de retour pour cet environnement.',503);
}
export async function persistTokens(uid:string,provider:Provider,tokens:{access_token:string;refresh_token?:string;expires_in:number}){
  if(!tokens.access_token)throw new Error('Missing token');
  const {data:existing,error}=await db.from('calendar_sources').select('id,refresh_token').eq('user_id',uid).eq('provider',provider).maybeSingle();
  if(error)throw new Error('Source indisponible');
  // Do not keep a previous user's refresh token when switching accounts.
  if(!tokens.refresh_token)throw new Error('Autorisation hors ligne non obtenue');
  const values={access_token:tokens.access_token,refresh_token:tokens.refresh_token,token_expires_at:new Date(Date.now()+Number(tokens.expires_in||3600)*1000).toISOString(),is_enabled:true,sync_mode:'read_write',updated_at:new Date().toISOString()};
  const result=existing?await db.from('calendar_sources').update(values).eq('id',existing.id).eq('user_id',uid):await db.from('calendar_sources').insert({user_id:uid,provider,label:provider==='microsoft'?'Microsoft 365':'Google Agenda',metadata:{},...values});
  if(result.error)throw new Error('Connexion non enregistrée');
}
