import { NextRequest } from 'next/server';
import { json,userFor } from '@/lib/calendar/workspace/serverAuth';
import { BridgeError } from '@/lib/calendar/workspace/iphoneSyncModel';
import { readBridgeBody } from '@/lib/calendar/workspace/iphoneSync';
import { multiStatus,multiPair,changeMulti,disconnectMulti } from '@/lib/calendar/workspace/iphoneMulti';
export const dynamic='force-dynamic';
function fail(e:unknown){return json({error:e instanceof BridgeError?e.message:'Multi-agendas indisponible.'},e instanceof BridgeError?e.status:500);}
export async function GET(req:NextRequest){try{const uid=await userFor(req);return uid?json(await multiStatus(uid)):json({error:'Connexion requise.'},401);}catch(e){return fail(e);}}
export async function POST(req:NextRequest){try{const uid=await userFor(req);if(!uid)return json({error:'Connexion requise.'},401);const body=await readBridgeBody(req,1000);if(!body||body.consent!==true||Object.keys(body).some(k=>!['consent','titlesConsent'].includes(k))||(body.titlesConsent!==undefined&&typeof body.titlesConsent!=='boolean'))throw new BridgeError('Autorisation requise.');return json(await multiPair(uid,body.titlesConsent===true));}catch(e){return fail(e);}}
export async function PATCH(req:NextRequest){try{const uid=await userFor(req);return uid?json(await changeMulti(uid,await readBridgeBody(req,15000))):json({error:'Connexion requise.'},401);}catch(e){return fail(e);}}
export async function DELETE(req:NextRequest){try{const uid=await userFor(req);return uid?json(await disconnectMulti(uid)):json({error:'Connexion requise.'},401);}catch(e){return fail(e);}}
