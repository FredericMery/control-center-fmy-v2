import { NextRequest } from 'next/server';
import { json } from '@/lib/calendar/workspace/serverAuth';
import { BridgeError } from '@/lib/calendar/workspace/iphoneSyncModel';
import { acceptPairing,readBridgeBody } from '@/lib/calendar/workspace/iphoneSync';
export const dynamic='force-dynamic';
export async function POST(req:NextRequest){
  // Diagnostic without credentials, request content or personal identifiers.
  console.info('HPLUS_IPHONE pair received');
  let stage='read-body';
  try{
    const body=await readBridgeBody(req,2048);
    if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).length!==1||!Object.prototype.hasOwnProperty.call(body,'code'))throw new BridgeError('Code d’association requis.');
    stage='validate-and-associate';
    const result=await acceptPairing(body?.code);
    console.info('HPLUS_IPHONE pair succeeded');
    return json(result);
  }
  catch(e){
    const status=e instanceof BridgeError?e.status:500;
    console.info(`HPLUS_IPHONE pair rejected stage=${stage} status=${status}`);
    return json({error:e instanceof BridgeError?e.message:'Association iPhone indisponible.'},status);
  }
}
