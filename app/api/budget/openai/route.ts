import { NextRequest, NextResponse } from 'next/server';
import { getUserIdFromRequest } from '@/lib/auth/serverAuth';
import { isBudgetOwner } from '@/lib/budget/access';
import { fetchProjectCosts, parseModuleKeyMap } from '@/lib/budget/openaiCosts';

export const dynamic='force-dynamic';
export const maxDuration=60;
const json=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:{'Cache-Control':'private, no-store'}});
export async function GET(req:NextRequest){
  const uid=await getUserIdFromRequest(req);
  if(!uid)return json({error:'Connexion requise.'},401);
  if(!isBudgetOwner(uid))return json({error:'Accès réservé.'},403);
  const days=Number(req.nextUrl.searchParams.get('days')||30);
  if(![7,30,90].includes(days))return json({error:'Période invalide.'},400);
  const key=process.env.OPENAI_BUDGET_ADMIN_KEY,projectId=process.env.OPENAI_BUDGET_PROJECT_ID;
  if(!key||!projectId)return json({status:'not_configured'});
  try{return json(await fetchProjectCosts({key,projectId,days,moduleKeys:parseModuleKeyMap(process.env.OPENAI_BUDGET_MODULE_KEY_IDS)}));}
  catch{return json({status:'unavailable',error:'Impossible de récupérer les coûts officiels. Vérifie la configuration du projet et de la clé administrative.'},502);}
}
