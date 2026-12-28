import { NextRequest } from 'next/server';
import { json,userFor,CalendarError } from '@/lib/calendar/workspace/serverAuth';
import { makeState,setStateCookie,requireCallbackOrigin } from '@/lib/calendar/workspace/oauth';
import { googleConfigured } from '@/lib/calendar/workspace/provider';
export async function GET(req:NextRequest){
  try{
    const uid=await userFor(req);if(!uid)return json({error:'Connexion requise.'},401);
    if(!googleConfigured())throw new CalendarError('Google Agenda n’est pas encore configuré par l’administrateur.',503);
    requireCallbackOrigin(req,process.env.GOOGLE_CALENDAR_REDIRECT_URI);
    const state=makeState(uid,'google');
    const q=new URLSearchParams({client_id:process.env.GOOGLE_CALENDAR_CLIENT_ID!,redirect_uri:process.env.GOOGLE_CALENDAR_REDIRECT_URI!,response_type:'code',scope:'https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.calendarlist.readonly',access_type:'offline',prompt:'consent select_account',state});
    const res=json({authorizationUrl:'https://accounts.google.com/o/oauth2/v2/auth?'+q});setStateCookie(res,'google',state);return res;
  }catch(e){return json({error:e instanceof CalendarError?e.message:'Connexion Google indisponible.'},e instanceof CalendarError?e.status:503);}
}
