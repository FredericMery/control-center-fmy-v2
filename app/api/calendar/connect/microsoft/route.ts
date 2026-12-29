import { NextRequest } from 'next/server';
import { getMicrosoftAuthUrl } from '@/lib/calendar/connectors/microsoft';
import { json,userFor,CalendarError } from '@/lib/calendar/workspace/serverAuth';
import { makeState,setStateCookie,requireCallbackOrigin } from '@/lib/calendar/workspace/oauth';
export async function GET(req:NextRequest){
  try{
    const uid=await userFor(req);if(!uid)return json({error:'Connexion requise.'},401);
    requireCallbackOrigin(req,process.env.MICROSOFT_REDIRECT_URI);
    const state=makeState(uid,'microsoft');
    const loginHint=req.nextUrl.searchParams.get('loginHint')||'';
    const res=json({authorizationUrl:getMicrosoftAuthUrl({state,prompt:'select_account',loginHint:loginHint.includes('@')?loginHint.slice(0,255):undefined})});
    setStateCookie(res,'microsoft',state);return res;
  }catch(e){return json({error:e instanceof CalendarError?e.message:'Microsoft 365 n’est pas configuré sur cet environnement.'},e instanceof CalendarError?e.status:503);}
}
