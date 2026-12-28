import { NextRequest } from 'next/server';
import { json } from '@/lib/calendar/workspace/serverAuth';
import { BridgeError,tokenId } from '@/lib/calendar/workspace/iphoneSyncModel';
import { receiveSnapshot,readBridgeBody } from '@/lib/calendar/workspace/iphoneSync';
export const dynamic='force-dynamic';
export async function POST(req:NextRequest){
  try{const token=req.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1];tokenId(token,'sync');return json(await receiveSnapshot(token,await readBridgeBody(req)));}
  catch(e){const message=e instanceof BridgeError?e.message:'Synchronisation iPhone indisponible.';return json({accepted:false,message,error:message},e instanceof BridgeError?e.status:500);}
}
