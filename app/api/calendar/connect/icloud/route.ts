import { NextRequest } from 'next/server';
import { db,json,userFor,CalendarError } from '@/lib/calendar/workspace/serverAuth';
import { ICLOUD_ADAPTER,sealCredentials } from '@/lib/calendar/workspace/icloudCredentials';
import { dav } from '@/lib/calendar/workspace/icloudDav';
export const dynamic='force-dynamic';
export const maxDuration=60;
function fail(e:unknown){return json({error:e instanceof CalendarError?e.message:'Connexion iCloud impossible. Réessaie.'},e instanceof CalendarError?e.status:500);}
export async function POST(req:NextRequest){
  try{
    const uid=await userFor(req);if(!uid)return json({error:'Connexion requise.'},401);
    const body=await req.json(),email=typeof body.email==='string'?body.email.trim():'',password=typeof body.password==='string'?body.password.trim():'';
    if(email.length>254||!/^[^\s:@]+@[^\s:@]+\.[^\s:@]+$/.test(email)||! /^[a-z0-9]{4}(?:-[a-z0-9]{4}){3}$/i.test(password))return json({error:'Indique ton identifiant Apple et un mot de passe spécifique à l’application (quatre groupes de quatre caractères).'},400);
    const credentials={email,password},calendars=await dav(credentials).discover();
    if(!calendars.length)throw new CalendarError('Aucun calendrier iCloud accessible.',403);
    const {data:existing,error:lookup}=await db.from('calendar_sources').select('id').eq('user_id',uid).eq('provider','manual').contains('metadata',{adapter:ICLOUD_ADAPTER}).limit(1).maybeSingle();
    if(lookup)throw new CalendarError('Impossible de vérifier le compte.',502);
    const values={user_id:uid,provider:'manual',label:'Apple iCloud',is_enabled:true,access_token:sealCredentials(uid,credentials),refresh_token:null,token_expires_at:null,sync_mode:'read_write',metadata:{adapter:ICLOUD_ADAPTER}};
    const {error}=existing?await db.from('calendar_sources').update(values).eq('id',existing.id).eq('user_id',uid):await db.from('calendar_sources').insert(values);
    if(error)throw new CalendarError('Impossible d’enregistrer la connexion.',502);
    return json({connected:true,count:calendars.length});
  }catch(e){return fail(e);}
}
export async function DELETE(req:NextRequest){
  try{
    const uid=await userFor(req);if(!uid)return json({error:'Connexion requise.'},401);
    const {error}=await db.from('calendar_sources').update({is_enabled:false,access_token:null,refresh_token:null}).eq('user_id',uid).eq('provider','manual').contains('metadata',{adapter:ICLOUD_ADAPTER});
    if(error)throw new CalendarError('Impossible de déconnecter iCloud.',502);
    return json({connected:false});
  }catch(e){return fail(e);}
}
