import { NextRequest } from 'next/server';
import { db,json,userFor } from '@/lib/calendar/workspace/serverAuth';
import { bridgeStatus,readBridgeBody } from '@/lib/calendar/workspace/iphoneSync';
import { BridgeError } from '@/lib/calendar/workspace/iphoneSyncModel';
import { confirmSelection,readSelection } from '@/lib/calendar/workspace/iphoneSelection';
export const dynamic='force-dynamic';
const KEY='iphone_calendar_selection';
async function preferences(uid:string){
  const {data,error}=await db.from('scheduling_preferences').select('metadata').eq('user_id',uid).maybeSingle();
  if(error)throw new BridgeError('Impossible de charger le choix du calendrier.',502);
  return data?.metadata&&typeof data.metadata==='object'&&!Array.isArray(data.metadata)?data.metadata as Record<string,unknown>:{};
}
function fail(e:unknown){return json({error:e instanceof BridgeError?e.message:'Paramétrage iPhone indisponible.'},e instanceof BridgeError?e.status:500);}
export async function GET(req:NextRequest){
  try{const uid=await userFor(req);if(!uid)return json({error:'Connexion requise.'},401);const status=await bridgeStatus(uid),selection=readSelection((await preferences(uid))[KEY]);return json({selection:status.connected&&selection&&(!status.pairedAt||Date.parse(selection.receipt)>=Date.parse(status.pairedAt))?selection:null});}catch(e){return fail(e);}
}
// Start a verification with a server timestamp, without changing pairing or occupancy.
export async function POST(req:NextRequest){
  try{const uid=await userFor(req);if(!uid)return json({error:'Connexion requise.'},401);const status=await bridgeStatus(uid);if(!status.connected||status.pairPending)throw new BridgeError('Associe d’abord ton iPhone.',409);return json({after:new Date().toISOString(),status});}catch(e){return fail(e);}
}
export async function PATCH(req:NextRequest){
  try{const uid=await userFor(req);if(!uid)return json({error:'Connexion requise.'},401);
    const body=await readBridgeBody(req,2048),selection=confirmSelection(body,await bridgeStatus(uid));
    const metadata=await preferences(uid);
    const {error}=await db.from('scheduling_preferences').upsert({user_id:uid,metadata:{...metadata,[KEY]:selection}},{onConflict:'user_id'});
    if(error)throw new BridgeError('Impossible d’enregistrer le choix du calendrier.',502);
    return json({selection});
  }catch(e){return fail(e);}
}
