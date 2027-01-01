import {getSupabaseAdminClient} from '@/lib/supabase/admin';
import {searchMemoriesByQuery} from '@/lib/memory/memoryService';
type Row={id:string;title:string;type:string;content:string|null;structured_data:Record<string,unknown>|null;rating:number|null;created_at:string;source:string|null};
const normalize=(s:string)=>s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
const clean=(value:unknown,max=1500)=>typeof value==='string'&&!value.startsWith('data:')?value.slice(0,max):'';
export function compact(row:Row){
  const d=row.structured_data||{},fields=d.template_fields&&typeof d.template_fields==='object'?d.template_fields as Record<string,unknown>:{};
  return {id:row.id,title:clean(row.title,250),type:row.type,category:clean(d.memory_type_name||d.theme||row.type,200),categoryId:clean(d.memory_type_id||row.type,200),content:clean(row.content,1800),fields:Object.fromEntries(Object.entries(fields).filter(([k,v])=>!/photo|image|affiche/i.test(k)&&typeof v==='string'&&!v.startsWith('data:')).slice(0,30).map(([k,v])=>[k,clean(v,350)])),rating:row.rating,created_at:row.created_at};
}
export function rankMemories(rows:ReturnType<typeof compact>[],question:string,semanticIds:string[],limit=60){
  const stop=new Set(['quel','quelle','quels','quelles','dans','avec','pour','moi','mes','mon','des','les','une','sur','est','que','qui','par','plus','sont','this','what','have','the','and']);
  const terms=normalize(question).split(/[^a-z0-9]+/).filter(t=>t.length>=3&&!stop.has(t));
  const semantic=new Map(semanticIds.map((id,i)=>[id,Math.max(1,35-i)]));
  return [...rows].sort((a,b)=>{
    const score=(r:typeof a)=>{
      const title=normalize(r.title+' '+r.category),detail=normalize(r.content+' '+JSON.stringify(r.fields));
      return terms.reduce((n,t)=>n+(title.includes(t)?18:0)+(detail.includes(t)?5:0),0)+(semantic.get(r.id)||0)+(r.rating||0)*.25;
    };
    return score(b)-score(a)||b.created_at.localeCompare(a.created_at)||a.id.localeCompare(b.id);
  }).slice(0,limit);
}
export async function retrieveMemories(userId:string,question:string){
  const db=getSupabaseAdminClient(),rows:Row[]=[];
  // Page through the user's complete catalog; never send image blobs or embeddings to the model.
  for(let offset=0;;offset+=500){
    const {data,error}=await db.from('memories').select('id,title,type,content,structured_data,rating,created_at,source').eq('user_id',userId).order('id',{ascending:true}).range(offset,offset+499);
    if(error)throw new Error('Impossible de consulter les mémoires');
    rows.push(...((data||[]) as Row[]).filter(r=>r.source!=='system_config'));
    if(!data||data.length<500)break;
  }
  // Legacy items were separately written by the old manual flow. Include those not mirrored into cards.
  const mirrored=new Set(rows.filter(r=>r.structured_data?.section_id).map(r=>String(r.structured_data?.section_id)+'|'+normalize(r.title)));
  let legacyAvailable=true;
  for(let offset=0;;offset+=500){
    const {data,error}=await db.from('memory_items').select('id,item_title,created_at,section_id,memory_sections!inner(user_id,section_name,template_id),memory_item_values(field_value,memory_fields(field_label))').eq('memory_sections.user_id',userId).eq('archived',false).order('id',{ascending:true}).range(offset,offset+499);
    if(error){legacyAvailable=false;break;}
    for(const entry of (data||[]) as any[]){
      if(mirrored.has(entry.section_id+'|'+normalize(entry.item_title)))continue;
      const section=Array.isArray(entry.memory_sections)?entry.memory_sections[0]:entry.memory_sections;
      if(section?.user_id!==userId)continue;
      const fields=Object.fromEntries((entry.memory_item_values||[]).map((v:any)=>[String(v.memory_fields?.field_label||''),v.field_value]).filter(([k,v]:[string,unknown])=>k&&typeof v==='string'));
      rows.push({id:entry.id,title:entry.item_title,type:section.template_id||'other',content:null,structured_data:{memory_type_name:section.section_name,memory_type_id:entry.section_id,template_fields:fields},rating:null,created_at:entry.created_at,source:'legacy'});
    }
    if(!data||data.length<500)break;
  }
  const compacted=rows.map(compact);
  const semantic=await searchMemoriesByQuery({userId,query:question,limit:35}).catch(()=>[]);
  const selected=rankMemories(compacted,question,semantic.map(x=>x.id));
  const categories:Record<string,{count:number;rated:number;ratingSum:number}>={};
  for(const r of compacted){const name=r.category||r.type||'Autre';const c=categories[name]||{count:0,rated:0,ratingSum:0};c.count++;if(r.rating!==null){c.rated++;c.ratingSum+=r.rating;}categories[name]=c;}
  return {total:compacted.length,categories,selected,legacyAvailable,completeDetails:selected.length===compacted.length&&legacyAvailable};
}
