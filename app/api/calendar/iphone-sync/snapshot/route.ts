import { NextRequest } from 'next/server';
import { json } from '@/lib/calendar/workspace/serverAuth';
import { BridgeError,tokenId } from '@/lib/calendar/workspace/iphoneSyncModel';
import { receiveSnapshot,readBridgeBody } from '@/lib/calendar/workspace/iphoneSync';
export const dynamic='force-dynamic';
export async function POST(req:NextRequest){
  // Diagnostic without tokens, calendar data, request headers or identifiers.
  console.info('HPLUS_IPHONE snapshot received');
  let stage='authorization-format';
  try{
    const token=req.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1];
    tokenId(token,'sync');
    stage='read-body';
    const body=await readBridgeBody(req);
    stage='validate-and-save';
    const result=await receiveSnapshot(token,body);
    console.info(`HPLUS_IPHONE snapshot finished accepted=${result.accepted}`);
    return json(result);
  }
  catch(e){
    const status=e instanceof BridgeError?e.status:500;
    console.info(`HPLUS_IPHONE snapshot rejected stage=${stage} status=${status}`);
    const message=e instanceof BridgeError?e.message:'Synchronisation iPhone indisponible.';
    return json({accepted:false,message,error:message},status);
  }
}
