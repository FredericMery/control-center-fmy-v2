import { NextRequest } from 'next/server';
import { json } from '@/lib/calendar/workspace/serverAuth';
import { BridgeError } from '@/lib/calendar/workspace/iphoneSyncModel';
import { acceptPairing,readBridgeBody } from '@/lib/calendar/workspace/iphoneSync';
export const dynamic='force-dynamic';
export async function POST(req:NextRequest){
  try{const body=await readBridgeBody(req,2048);return json(await acceptPairing(body?.code));}
  catch(e){return json({error:e instanceof BridgeError?e.message:'Association iPhone indisponible.'},e instanceof BridgeError?e.status:500);}
}
