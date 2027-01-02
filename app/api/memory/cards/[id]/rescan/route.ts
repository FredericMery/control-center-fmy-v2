import {NextRequest,NextResponse} from 'next/server';
import {getUserIdFromRequest} from '@/lib/auth/serverAuth';
import {getMemoryById} from '@/lib/memory/memoryService';
import {canUseMemoryAi} from '@/lib/memory/access';
import {requireValidationCode} from '@/lib/ai/client';
import {resolveRequestLanguage} from '@/lib/i18n/serverLanguage';
import {smartScan} from '@/lib/memory/smartScan';
import {rescanPhotos} from '@/lib/memory/rescan';
export const runtime='nodejs';
export const maxDuration=120;
const processing=new Set<string>();
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store'}});
export async function POST(request:NextRequest,{params}:{params:Promise<{id:string}>}){
  let lock='';
  try{
    const uid=await getUserIdFromRequest(request);
    if(!uid)return reply({error:'Connexion requise.'},401);
    if(!await canUseMemoryAi(uid))return reply({error:'Accès au module Mémoire IA requis.'},403);
    const body=await request.json();
    try{requireValidationCode(body.validationCode);}catch{return reply({error:'Code de validation IA invalide.'},401);}
    const {id}=await params;
    const memory=await getMemoryById(uid,id);
    if(!memory)return reply({error:'Mémoire introuvable.'},404);
    let photos:string[];
    try{photos=rescanPhotos(memory.source_image);}catch(e){return reply({error:e instanceof Error?e.message:'Photos indisponibles.'},400);}
    const key=uid+':'+id;if(processing.has(key))return reply({error:'Analyse déjà en cours.'},429);
    processing.add(key);lock=key;
    const category=typeof body.categoryId==='string'?body.categoryId.trim().slice(0,100):'';
    const result=await smartScan(uid,photos,category==='other'?'':category,resolveRequestLanguage(request),{rescan:true});
    return reply({...result,photoCount:photos.length});
  }catch{return reply({error:'Analyse complète impossible. Vérifie que toutes les photos sont accessibles, puis réessaie.'},502);}
  finally{if(lock)processing.delete(lock);}
}
