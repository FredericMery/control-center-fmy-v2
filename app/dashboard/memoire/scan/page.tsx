'use client';
import Link from 'next/link';
import {useEffect,useRef,useState} from 'react';
import {getAuthHeaders} from '@/lib/auth/clientSession';
import {readMemoryCode,rememberMemoryCode,clearMemoryCode} from '@/lib/memory/clientUnlock';
import {serializeMemoryPhotosWithPrimary} from '@/lib/memoryPhotoValue';
import {useI18n} from '@/components/providers/LanguageProvider';

type Field={id:string;label:string;type:string;options:string[]|null;required?:boolean};
type Category={id:string;templateId:string;name:string;fields:Field[]};
type Result={categoryId:string;uncertain:boolean;duplicates:{id:string;title:string}[];parsed:{title:string;summary:string;structured_data:{template_fields:Record<string,string>;keywords:string[]}};rawText:string};
const key=(s:string)=>s.toLowerCase().trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9\s]/g,'').replace(/\s+/g,'_');
const box='rounded-2xl border border-slate-600/50 bg-slate-900/65 p-4';
const field='w-full rounded-xl border border-slate-600 bg-slate-800/80 p-3 text-white text-sm';
const primary='w-full rounded-xl bg-emerald-300 px-4 py-3 font-semibold text-slate-900 disabled:opacity-40';
const secondary='rounded-xl border border-slate-600 px-4 py-3 text-sm text-slate-200 disabled:opacity-40';
async function prepare(file:File):Promise<string>{
  const url=URL.createObjectURL(file);
  try{
    const img=new Image(); img.src=url; await img.decode();
    const scale=Math.min(1,1700/Math.max(img.naturalWidth,img.naturalHeight));
    const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
    const ctx=canvas.getContext('2d');if(!ctx)throw new Error('Photo illisible');
    ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);
    let quality=.86,data=canvas.toDataURL('image/jpeg',quality);
    while(data.length>1_220_000&&quality>.35){quality-=.1;data=canvas.toDataURL('image/jpeg',quality);}
    if(data.length>1_220_000)throw new Error('Photo trop volumineuse.');
    return data;
  }finally{URL.revokeObjectURL(url);}
}
export default function MemoryScanPage(){
  const {t}=useI18n();
  const camera=useRef<HTMLInputElement>(null),gallery=useRef<HTMLInputElement>(null),lock=useRef(false);
  const [types,setTypes]=useState<Category[]>([]),[code,setCode]=useState(readMemoryCode),[unlocked,setUnlocked]=useState(Boolean(readMemoryCode())),[images,setImages]=useState<string[]>([]),[primaryPhoto,setPrimaryPhoto]=useState(0),[result,setResult]=useState<Result|null>(null),[categoryId,setCategoryId]=useState(''),[title,setTitle]=useState(''),[summary,setSummary]=useState(''),[values,setValues]=useState<Record<string,string>>({}),[rating,setRating]=useState(0),[expanded,setExpanded]=useState(false),[busy,setBusy]=useState(''),[error,setError]=useState(''),[saved,setSaved]=useState(false),[allowDuplicate,setAllowDuplicate]=useState(false);
  useEffect(()=>{let active=true;void(async()=>{try{const r=await fetch('/api/memory/types',{headers:await getAuthHeaders(false)});const j=await r.json();if(!r.ok)throw Error();if(active)setTypes(j.types||[]);}catch{if(active)setError('Impossible de charger les catégories. Recharge la page.');}})();return()=>{active=false;};},[]);
  const cat=types.find(x=>x.id===categoryId);
  async function analyze(next:string[],forced='',replacement=false){
    if(lock.current||!code.trim()||!next.length)return;
    lock.current=true;setBusy('Analyse de ta photo…');setError('');
    try{
      const r=await fetch('/api/memory/assistant/scan',{method:'POST',headers:await getAuthHeaders(),body:JSON.stringify({smart:true,images:next,categoryId:forced,validationCode:code})});
      const j=await r.json();if(!r.ok){if(r.status===401){clearMemoryCode();setUnlocked(false);}throw Error(j.error||'Analyse impossible');}rememberMemoryCode(code);setUnlocked(true);
      setResult(j);setCategoryId(j.categoryId);setTitle(j.parsed.title);setSummary(j.parsed.summary);setValues(j.parsed.structured_data.template_fields||{});setAllowDuplicate(false);setSaved(false);
      if(!replacement){setRating(0);setExpanded(false);}
    }catch(e){setError(e instanceof Error?e.message:'Analyse impossible. Réessaie.');}
    finally{lock.current=false;setBusy('');}
  }
  async function select(e:React.ChangeEvent<HTMLInputElement>){
    const files=Array.from(e.target.files||[]);e.target.value='';if(!files.length||lock.current)return;
    setError('');setBusy('Préparation de la photo…');lock.current=true;
    let next:string[]=[];
    try{next=[...images,...await Promise.all(files.slice(0,3-images.length).map(prepare))];setImages(next);setResult(null);setSaved(false);}
    catch{setError('Photo illisible. Essaie une photo JPEG ou reprends-la.');}
    finally{lock.current=false;setBusy('');}
    if(next.length)await analyze(next);
  }
  function reset(){setImages([]);setPrimaryPhoto(0);setResult(null);setTitle('');setSummary('');setValues({});setCategoryId('');setSaved(false);setError('');setRating(0);setAllowDuplicate(false);setExpanded(false);}
  async function save(){
    if(!cat||!title.trim()||!result||lock.current||saved||result.duplicates.length&&!allowDuplicate)return;
    lock.current=true;setBusy('Enregistrement…');setError('');
    try{
      const resultFields=Object.fromEntries(cat.fields.map(f=>[key(f.label),f.type==='rating'&&rating?String(rating):values[key(f.label)]?.trim()||'']).filter(([,v])=>v));
      const r=await fetch('/api/memory/cards',{method:'POST',headers:await getAuthHeaders(),body:JSON.stringify({validationCode:code,title:title.trim(),type:cat.templateId,content:summary,rating:rating||null,source:'assistant_scan',source_image:serializeMemoryPhotosWithPrimary(images,primaryPhoto),structured_data:{template_id:cat.templateId,category_id:cat.templateId,theme:cat.name,memory_type_id:cat.id,memory_type_name:cat.name,template_fields:resultFields,keywords:result.parsed.structured_data.keywords,raw_ocr_text:result.rawText}})});
      const j=await r.json();if(!r.ok||!j.memory?.id)throw Error(j.error||'Enregistrement impossible');setSaved(true);
    }catch(e){setError(e instanceof Error?e.message:'Enregistrement impossible');}
    finally{lock.current=false;setBusy('');}
  }
  const visible=(cat?.fields||[]).filter(f=>expanded||Boolean(values[key(f.label)])||f.required).filter(f=>f.type!=='rating');
  return <main className="min-h-screen bg-gradient-to-br from-slate-950 via-slate-900 to-emerald-950 p-4 text-white">
    <div className="mx-auto max-w-xl space-y-4 pb-20">
      <header className="flex items-center justify-between"><Link href="/dashboard/memoire" className={secondary}>‹ {t('common.back')}</Link><h1 className="text-xl font-semibold">Scan intelligent</h1></header>
      {!saved&&<details className={box} open={!unlocked}><summary className="cursor-pointer text-sm text-slate-300">Code de validation IA {code?'✓':''}</summary><input className={field+' mt-3'} type="password" autoComplete="off" value={code} onChange={e=>setCode(e.target.value)} placeholder="Code de validation" aria-label="Code de validation IA" /></details>}
      <input ref={camera} type="file" accept="image/*" capture="environment" className="hidden" onChange={select}/>
      <input ref={gallery} type="file" accept="image/*" multiple className="hidden" onChange={select}/>
      {!images.length&&<section className={box+' space-y-4 text-center'}><div className="mx-auto flex h-20 w-20 items-center justify-center rounded-full border border-emerald-300/40 bg-emerald-400/10 text-4xl">◎</div><h2 className="text-2xl font-semibold">Une photo, un souvenir</h2><p className="text-sm text-slate-300">H+ identifie et préremplit la fiche automatiquement.</p><button className={primary} disabled={!code.trim()||!!busy||!types.length} onClick={()=>camera.current?.click()}>Prendre une photo</button><button className={secondary+' w-full'} disabled={!code.trim()||!!busy||!types.length} onClick={()=>gallery.current?.click()}>Choisir dans mes photos</button></section>}
      {images.length>0&&<section className={box+' space-y-3'}><div className="grid gap-2" style={{gridTemplateColumns:'repeat('+images.length+', minmax(0, 1fr))'}}>
        {images.map((img,i)=>{
          const selected=i===primaryPhoto;
          return <button key={i} type="button" disabled={saved||busy==='Enregistrement…'} aria-pressed={selected} aria-label={'Photo '+(i+1)+(selected?' · Photo fiche':' · Choisir comme photo fiche')} onClick={()=>setPrimaryPhoto(i)} className={'relative min-w-0 overflow-hidden rounded-xl border-2 bg-slate-950 text-left transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-300 '+(selected?'border-emerald-300 ring-1 ring-emerald-300/40':'border-slate-700/70 hover:border-slate-400')}>
            <img src={img} alt={'Photo '+(i+1)} className="h-32 w-full object-contain"/>
            {selected&&<span className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-1 bg-emerald-300/95 px-1 py-1 text-[10px] font-semibold leading-tight text-emerald-950 sm:text-xs">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 6h4l2-3h4l2 3h4a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2Z"/><circle cx="12" cy="13" r="3"/></svg>
              Photo fiche
            </span>}
          </button>;
        })}
      </div>{images.length>1&&!saved&&<p className="text-xs text-slate-400">Touche une photo pour la choisir comme photo de la fiche.</p>}{!saved&&<div className="flex flex-wrap gap-2">{images.length<3&&<button className={secondary} disabled={!!busy||!code} onClick={()=>camera.current?.click()}>+ Une photo</button>}<button className={secondary} disabled={!!busy} onClick={reset}>Recommencer</button>{!result&&<><button className={secondary} disabled={!!busy||!code} onClick={()=>void analyze(images)}>Relancer l’analyse</button>{error&&<button className={secondary} onClick={()=>{const c=types.find(x=>x.templateId==='ideas')||types[0];if(!c)return;setCategoryId(c.id);setResult({categoryId:c.id,uncertain:true,duplicates:[],parsed:{title:'',summary:'',structured_data:{template_fields:{},keywords:[]}},rawText:''});setTitle('');setSummary('');setValues({});setError('');setExpanded(true);}}>Saisir manuellement</button>}</>}</div>}</section>}
      {busy&&<section className={box} role="status"><div className="flex items-center gap-3 text-emerald-200"><span className="h-5 w-5 animate-spin rounded-full border-2 border-emerald-200 border-t-transparent"/>{busy}</div><div className="mt-3 h-1 animate-pulse rounded-full bg-emerald-300/50"/></section>}
      {error&&<p role="alert" className="rounded-xl border border-rose-400/40 bg-rose-950/60 p-3 text-sm text-rose-100">{error}</p>}
      {result&&!saved&&<section className={box+' space-y-4'}>
        <p className="text-sm text-emerald-300">✓ Fiche proposée par H+</p>
        <label className="block text-xs text-slate-300">Catégorie {result.uncertain?'· à vérifier':''}<select className={field+' mt-1'} value={categoryId} disabled={!!busy} onChange={e=>void analyze(images,e.target.value,true)}>{types.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <label className="block text-xs text-slate-300">Titre<input className={field+' mt-1 text-lg font-semibold'} value={title} onChange={e=>setTitle(e.target.value)} disabled={!!busy}/></label>
        {summary&&<p className="text-sm leading-relaxed text-slate-200">{summary}</p>}
        {visible.map(f=><label key={f.id} className="block text-xs text-slate-400">{f.label}{f.type==='select'&&f.options?.length?<select className={field+' mt-1'} value={values[key(f.label)]||''} onChange={e=>setValues(v=>({...v,[key(f.label)]:e.target.value}))}><option value="">Non renseigné</option>{f.options.map(x=><option key={x}>{x}</option>)}</select>:<input className={field+' mt-1'} value={values[key(f.label)]||''} onChange={e=>setValues(v=>({...v,[key(f.label)]:e.target.value}))} placeholder="Non renseigné"/>}</label>)}
        <button type="button" className="text-sm text-cyan-200 underline" onClick={()=>setExpanded(x=>!x)}>{expanded?'Réduire les détails':'Modifier / voir tous les champs'}</button>
        {expanded&&<label className="block text-xs text-slate-400">Commentaire / résumé<textarea className={field+' mt-1'} rows={4} value={summary} onChange={e=>setSummary(e.target.value)}/></label>}
        <div><p className="text-xs text-slate-400">Ton appréciation (facultatif)</p><div className="mt-1 flex justify-center gap-3">{[1,2,3,4,5].map(n=><button key={n} aria-label={n+' étoiles'} aria-pressed={rating===n} onClick={()=>setRating(rating===n?0:n)} className={'text-3xl '+(rating>=n?'text-amber-300':'text-slate-500')}>★</button>)}</div></div>
        {result.duplicates.length>0&&<label className="block rounded-xl border border-amber-300/40 p-3 text-sm text-amber-100"><input type="checkbox" checked={allowDuplicate} onChange={e=>setAllowDuplicate(e.target.checked)}/> Mémoire similaire : {result.duplicates.map(d=>d.title).join(', ')}. Enregistrer quand même.</label>}
        <button className={primary} disabled={!!busy||!title.trim()||!cat||!!(result.duplicates.length&&!allowDuplicate)} onClick={()=>void save()}>✓ Enregistrer ma mémoire</button>
      </section>}
      {saved&&<section className={box+' space-y-4 text-center'}><h2 className="text-xl text-emerald-200">✓ Mémoire enregistrée</h2><p>{title}</p><button className={primary} onClick={reset}>Scanner une autre mémoire</button><Link className="block text-sm text-cyan-200" href="/dashboard/memoire/list">Voir mes mémoires</Link></section>}
    </div>
  </main>;
}
