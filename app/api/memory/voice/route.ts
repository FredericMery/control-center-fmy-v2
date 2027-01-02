import { canUseMemoryAi } from '@/lib/memory/access';
import { requireValidationCode } from '@/lib/ai/client';
import { after,NextRequest } from 'next/server';
import { db,json } from '@/lib/calendar/workspace/serverAuth';
import { realtimeCallId,voiceSession,memoryFirstName,AGENDA_VOICE,VOICE_DAILY_SESSIONS,VOICE_SECONDS } from '@/lib/memory/voice';
export const runtime='nodejs';
// Includes setup and the server-side hangup after the four-minute call.
export const maxDuration=300;
const marker='memoire:voice-session';
const callPrefix='memoire:voice-call:';
const pending=new Set<string>();
async function hangup(id:string,key:string){
  try{await fetch('https://api.openai.com/v1/realtime/calls/'+encodeURIComponent(id)+'/hangup',{method:'POST',headers:{Authorization:'Bearer '+key},signal:AbortSignal.timeout(8000)});}catch{}
}
export async function POST(req:NextRequest){
  let uid:string|null=null,locked=false;
  try{
    const token=req.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1];
    if(!token)return json({error:'Connexion requise.'},401);
    const {data:auth,error:authError}=await db.auth.getUser(token);
    uid=authError?null:auth.user?.id||null;
    if(!uid)return json({error:'Connexion requise.'},401);
    const key=process.env.OPENAI_API_KEY;if(!key)return json({error:'Assistant vocal indisponible.'},503);
    const body=await req.json();
    if(body.action==='stop'){
      const id=realtimeCallId(typeof body.callId==='string'?body.callId:null);
      if(!id)return json({error:'Session invalide.'},400);
      const {count,error}=await db.from('ai_usage_logs').select('id',{count:'exact',head:true}).eq('user_id',uid).eq('service',callPrefix+id);
      if(error||!count)return json({error:'Session introuvable.'},404);
      await hangup(id,key);return json({ok:true});
    }
    if(!await canUseMemoryAi(uid))return json({error:'Accès au module Mémoire IA requis.'},403);
    try{requireValidationCode(body.validationCode);}catch{return json({error:'Code de validation IA invalide.'},401);}
    if(body.action!=='start'||typeof body.sdp!=='string'||body.sdp.length>40000||!body.sdp.startsWith('v=0'))return json({error:'Connexion audio invalide.'},400);
    if(pending.has(uid))return json({error:'Une connexion est déjà en cours.'},429);
    pending.add(uid);locked=true;
    const since=new Date();since.setUTCHours(0,0,0,0);
    const {count,error}=await db.from('ai_usage_logs').select('id',{count:'exact',head:true}).eq('user_id',uid).eq('service',marker).gte('created_at',since.toISOString());
    if(error)return json({error:'Impossible de vérifier le quota vocal.'},503);
    if((count||0)>=VOICE_DAILY_SESSIONS)return json({error:'Limite quotidienne de conversations vocales atteinte. Réessaie demain.'},429);
    // Persist the attempt before opening a paid connection; fail closed on database error.
    const {error:insertError}=await db.from('ai_usage_logs').insert({user_id:uid,provider:'hippocampe',service:marker,tokens_used:0,cost_estimate:0});
    if(insertError)return json({error:'Impossible de vérifier le quota vocal.'},503);
    const form=new FormData();
    form.set('sdp',body.sdp);
    form.set('session',JSON.stringify(voiceSession(process.env.ENGLISH_MODEL_REALTIME_LIGHT||'gpt-realtime-2.1-mini',AGENDA_VOICE)));
    const r=await fetch('https://api.openai.com/v1/realtime/calls',{method:'POST',headers:{Authorization:'Bearer '+key},body:form,signal:AbortSignal.timeout(20000),cache:'no-store'});
    if(!r.ok)return json({error:'Connexion vocale indisponible. Réessaie ou utilise le mode de secours.'},502);
    const callId=realtimeCallId(r.headers.get('location'));
    if(!callId)return json({error:'Impossible de sécuriser la durée de la session.'},502);
    // Independent server-side expiry. Closing the browser alone is not the only safeguard.
    after(async()=>{await new Promise(resolve=>setTimeout(resolve,VOICE_SECONDS*1000));await hangup(callId,key);});
    const {error:callError}=await db.from('ai_usage_logs').insert({user_id:uid,provider:'hippocampe',service:callPrefix+callId,tokens_used:0,cost_estimate:0});
    if(callError){await hangup(callId,key);return json({error:'Impossible de sécuriser la session.'},503);}
    return json({sdp:await r.text(),callId,seconds:VOICE_SECONDS,firstName:memoryFirstName(auth.user?.user_metadata)});
  }catch{return json({error:'Assistant vocal indisponible.'},503);}
  finally{if(uid&&locked)pending.delete(uid);}
}


