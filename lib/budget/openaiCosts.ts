// The platform reports daily buckets in UTC. Never merge those amounts into
// the per-user H+ ledger: the OpenAI project can include multiple H+ users.
export const officialModuleLabels:Record<string,string>={english:'English Coach',agenda:'Agenda',assistant:'Assistant H+',memoire:'Mémoire',emails:'E-mails',courrier:'Courrier',reunions:'Réunions',depenses:'Notes de frais',taches:'Tâches',other:'Autres modules',unknown:'Non attribué'};
export function parseModuleKeyMap(value:string|undefined):Record<string,string>{
  if(!value)return {};
  const data:unknown=JSON.parse(value);
  if(!data||typeof data!=='object'||Array.isArray(data))throw new Error('Invalid module mapping');
  const map:Record<string,string>=Object.create(null);
  for(const [id,module] of Object.entries(data)){
    if(!/^[A-Za-z0-9_-]{1,200}$/.test(id)||typeof module!=='string'||!Object.hasOwn(officialModuleLabels,module)||module==='unknown')throw new Error('Invalid module mapping');
    map[id]=module;
  }
  return map;
}
export type OfficialCosts={status:'connected';currency:'usd';timezone:'UTC';from:string;to:string;asOf:string;total:number;modules:Record<string,number>;items:{label:string;amount:number}[];days:{date:string;total:number;modules:Record<string,number>;items:{label:string;amount:number}[]}[]};
const DAY=86400;
const dayString=(s:number)=>new Date(s*1000).toISOString().slice(0,10);
export function costWindow(days:number,now:Date){
  if(![7,30,90].includes(days))throw new Error('Invalid period');
  const end=Math.floor(now.getTime()/1000),today=Math.floor(end/DAY)*DAY;
  return {start:today-(days-1)*DAY,end,last:today};
}
type CostBucket={start_time:number;end_time:number;results:{amount:{value:number;currency:string};project_id:string|null;line_item:string|null;api_key_id?:string|null}[]};
type CostPage={data:CostBucket[];has_more:boolean;next_page:string|null};
export async function fetchProjectCosts(args:{projectId:string;key:string;days:number;now?:Date;fetcher?:typeof fetch;moduleKeys?:Record<string,string>}):Promise<OfficialCosts>{
  if(!/^proj_[A-Za-z0-9_-]+$/.test(args.projectId)||!args.key.trim())throw new Error('Invalid setup');
  const now=args.now??new Date(),{start,end,last}=costWindow(args.days,now);
  const request=args.fetcher??fetch;
  const moduleKeys=args.moduleKeys??{},groupKeys=Object.keys(moduleKeys).length>0;
  const buckets=new Map<number,{date:string;total:number;items:Map<string,number>;modules:Map<string,number>}>();
  for(let s=start;s<=last;s+=DAY)buckets.set(s,{date:dayString(s),total:0,items:new Map(),modules:new Map()});
  const seen=new Set<number>(),cursors=new Set<string>();
  let cursor:string|null=null;
  for(let i=0;i<10;i++){
    const url=new URL('https://api.openai.com/v1/organization/costs');
    url.searchParams.set('start_time',String(start));
    url.searchParams.set('end_time',String(end));
    url.searchParams.set('bucket_width','1d');
    url.searchParams.set('limit','180');
    url.searchParams.append('project_ids[]',args.projectId);
    url.searchParams.append('group_by[]','project_id');
    url.searchParams.append('group_by[]','line_item');
    if(groupKeys)url.searchParams.append('group_by[]','api_key_id');
    if(cursor)url.searchParams.set('page',cursor);
    const res=await request(url,{headers:{Authorization:'Bearer '+args.key},cache:'no-store',signal:AbortSignal.timeout(12000),redirect:'error'});
    if(!res.ok)throw new Error('Provider request failed');
    const page=await res.json() as CostPage;
    if(!Array.isArray(page.data)||typeof page.has_more!=='boolean')throw new Error('Invalid provider response');
    for(const bucket of page.data){
      const day=buckets.get(bucket.start_time);
      if(!day||seen.has(bucket.start_time)||!Array.isArray(bucket.results))throw new Error('Unexpected bucket');
      seen.add(bucket.start_time);
      for(const row of bucket.results){
        // Fail closed rather than accidentally displaying an organization-wide amount.
        if(row.project_id!==args.projectId||row.amount?.currency?.toLowerCase()!=='usd'||typeof row.amount.value!=='number'||!Number.isFinite(row.amount.value))throw new Error('Unexpected project or currency');
        const label=typeof row.line_item==='string'?row.line_item.slice(0,180):'Autre coût OpenAI';
        const id=typeof row.api_key_id==='string'&&Object.hasOwn(moduleKeys,row.api_key_id)?moduleKeys[row.api_key_id]:'unknown';
        day.modules.set(id,(day.modules.get(id)||0)+row.amount.value);
        day.total+=row.amount.value;
        day.items.set(label,(day.items.get(label)||0)+row.amount.value);
      }
    }
    if(!page.has_more){
      const sorted=(m:Map<string,number>)=>[...m.entries()].map(([label,amount])=>({label,amount})).sort((a,b)=>Math.abs(b.amount)-Math.abs(a.amount));
      const totalModules=new Map<string,number>(),totalItems=new Map<string,number>();
      for(const day of buckets.values()){
        for(const [key,value] of day.modules)totalModules.set(key,(totalModules.get(key)||0)+value);
        for(const [key,value] of day.items)totalItems.set(key,(totalItems.get(key)||0)+value);
      }
      const days=[...buckets.values()].map(x=>({date:x.date,total:x.total,modules:Object.fromEntries(x.modules),items:sorted(x.items)}));
      return {status:'connected',currency:'usd',timezone:'UTC',from:dayString(start),to:dayString(last),asOf:now.toISOString(),total:days.reduce((a,b)=>a+b.total,0),modules:Object.fromEntries(totalModules),items:sorted(totalItems),days};
    }
    if(typeof page.next_page!=='string'||!page.next_page||cursors.has(page.next_page))throw new Error('Invalid pagination');
    cursor=page.next_page;cursors.add(cursor);
  }
  throw new Error('Incomplete provider response');
}
