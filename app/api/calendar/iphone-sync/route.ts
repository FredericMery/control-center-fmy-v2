import { NextRequest } from 'next/server';
import { json,userFor } from '@/lib/calendar/workspace/serverAuth';
import { BridgeError } from '@/lib/calendar/workspace/iphoneSyncModel';
import { bridgeStatus,startPairing,disconnectBridge,readBridgeBody } from '@/lib/calendar/workspace/iphoneSync';
export const dynamic='force-dynamic';
function fail(e:unknown){return json({error:e instanceof BridgeError?e.message:'Connexion iPhone indisponible.'},e instanceof BridgeError?e.status:500);}
export async function GET(req:NextRequest){try{const uid=await userFor(req);if(!uid)return json({error:'Connexion requise.'},401);return json(await bridgeStatus(uid));}catch(e){return fail(e);}}
export async function POST(req:NextRequest){try{const uid=await userFor(req);if(!uid)return json({error:'Connexion requise.'},401);const body=req.body?await readBridgeBody(req,2048):{};if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(k=>k!=='shortcutVersion')||(body.shortcutVersion!==undefined&&body.shortcutVersion!=='universal-v1'&&body.shortcutVersion!=='legacy'))throw new BridgeError('Version du raccourci invalide.');return json(await startPairing(uid,body.shortcutVersion));}catch(e){return fail(e);}}
export async function DELETE(req:NextRequest){try{const uid=await userFor(req);if(!uid)return json({error:'Connexion requise.'},401);return json(await disconnectBridge(uid));}catch(e){return fail(e);}}
