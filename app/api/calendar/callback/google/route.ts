import { NextRequest } from 'next/server';
import { readState,finish,persistTokens } from '@/lib/calendar/workspace/oauth';
export async function GET(req:NextRequest){
  try{
    const code=req.nextUrl.searchParams.get('code');if(!code||req.nextUrl.searchParams.has('error'))return finish(req,'google',false);
    const uid=readState(req,'google',req.nextUrl.searchParams.get('state'));
    const res=await fetch('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({code,client_id:process.env.GOOGLE_CALENDAR_CLIENT_ID!,client_secret:process.env.GOOGLE_CALENDAR_CLIENT_SECRET!,redirect_uri:process.env.GOOGLE_CALENDAR_REDIRECT_URI!,grant_type:'authorization_code'}),cache:'no-store',signal:AbortSignal.timeout(10000)});
    if(!res.ok)throw new Error('OAuth failed');
    await persistTokens(uid,'google',await res.json());return finish(req,'google',true);
  }catch{return finish(req,'google',false);}
}
