import { NextRequest } from 'next/server';
import { json } from '@/lib/calendar/workspace/serverAuth';
import { BridgeError,tokenId } from '@/lib/calendar/workspace/iphoneSyncModel';
import { MAX_MULTI_BODY } from '@/lib/calendar/workspace/iphoneMultiModel';
import { readBridgeBody } from '@/lib/calendar/workspace/iphoneSync';
import { claimMulti,deviceCatalog,deviceSnapshot,deviceConfig } from '@/lib/calendar/workspace/iphoneMulti';
export const dynamic='force-dynamic';
type Context={params:Promise<{action:string}>};
const auth=(req:NextRequest)=>{const token=req.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1];tokenId(token,'sync');return token;};
const fail=(e:unknown)=>json({accepted:false,error:e instanceof BridgeError?e.message:'Multi-agendas indisponible.'},e instanceof BridgeError?e.status:500);
export async function GET(req:NextRequest,ctx:Context){try{if((await ctx.params).action!=='config')return json({error:'Action inconnue.'},404);return json(await deviceConfig(auth(req)));}catch(e){return fail(e);}}
export async function POST(req:NextRequest,ctx:Context){
  try{
    const {action}=await ctx.params;
    if(action==='pair'){const v=await readBridgeBody(req,1000);if(!v||Object.keys(v).length!==1||typeof v.code!=='string')throw new BridgeError('Code invalide.');return json(await claimMulti(v.code));}
    if(action==='catalog')return json(await deviceCatalog(auth(req),await readBridgeBody(req,15000)));
    if(action==='snapshot')return json(await deviceSnapshot(auth(req),await readBridgeBody(req,MAX_MULTI_BODY)));
    return json({error:'Action inconnue.'},404);
  }catch(e){return fail(e);}
}
