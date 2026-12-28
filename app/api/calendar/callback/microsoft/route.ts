import { NextRequest } from 'next/server';
import { exchangeMicrosoftCodeForToken } from '@/lib/calendar/connectors/microsoft';
import { readState,finish,persistTokens } from '@/lib/calendar/workspace/oauth';
export async function GET(req:NextRequest){
  try{
    const code=req.nextUrl.searchParams.get('code');if(!code||req.nextUrl.searchParams.has('error'))return finish(req,'microsoft',false);
    const uid=readState(req,'microsoft',req.nextUrl.searchParams.get('state'));
    await persistTokens(uid,'microsoft',await exchangeMicrosoftCodeForToken(code));return finish(req,'microsoft',true);
  }catch{return finish(req,'microsoft',false);}
}
