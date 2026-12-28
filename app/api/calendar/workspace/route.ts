import { NextRequest } from 'next/server';
import { json,userFor,CalendarError } from '@/lib/calendar/workspace/serverAuth';
import { workspace,saveWorkspacePreferences,mutateWorkspace } from '@/lib/calendar/workspace/service';
import { validRange, validateDraft } from '@/lib/calendar/workspace/model';
import { googleConfigured } from '@/lib/calendar/workspace/provider';
export const dynamic='force-dynamic';
export const maxDuration=60;
function fail(e:unknown){return json({error:e instanceof CalendarError?e.message:'Impossible de traiter cette demande. Réessaie.'},e instanceof CalendarError?e.status:500);}
export async function GET(req:NextRequest){
  try{
    const uid=await userFor(req);if(!uid)return json({error:'Connexion requise.'},401);
    const start=req.nextUrl.searchParams.get('start'),end=req.nextUrl.searchParams.get('end');
    if((start||end)&&(!start||!end||!validRange(start,end)))return json({error:'Période invalide (93 jours maximum).'},400);
    return json({...await workspace(uid,start&&end?{start,end}:undefined),googleConfigured:googleConfigured()});
  }catch(e){return fail(e);}
}
export async function PATCH(req:NextRequest){
  try{const uid=await userFor(req);if(!uid)return json({error:'Connexion requise.'},401);return json({preferences:await saveWorkspacePreferences(uid,await req.json())});}catch(e){return fail(e);}
}
export async function POST(req:NextRequest){
  try{
    const uid=await userFor(req);if(!uid)return json({error:'Connexion requise.'},401);
    const body=await req.json();const action=body.action;
    if(!['create','update','delete'].includes(action))return json({error:'Action invalide.'},400);
    const identity={calendarKey:String(body.calendarKey||''),id:typeof body.id==='string'?body.id:null,remoteId:typeof body.remoteId==='string'?body.remoteId:null,version:typeof body.version==='string'?body.version:null};
    let draft=null;
    if(action!=='delete'){try{draft=validateDraft(body.draft);}catch(e){return json({error:e instanceof Error?e.message:'Rendez-vous invalide.'},400);}}
    const result=await mutateWorkspace(uid,action,draft,identity,body.allowConflict===true);
    return json(result,'requiresConfirmation' in result?409:200);
  }catch(e){return fail(e);}
}
