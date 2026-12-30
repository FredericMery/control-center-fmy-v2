export type UsageRow = {
  id?:string; created_at:string; provider:string; service:string; module?:string|null;
  cost_kind?:string|null; feature?:string|null; model?:string|null;
  cost_estimate:number|string|null; tokens_used:number|null;
};
const paris=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'});
export const parisDay=(date:Date)=>{
  const parts=paris.formatToParts(date),p=(type:string)=>parts.find(x=>x.type===type)?.value;
  return p('year')+'-'+p('month')+'-'+p('day');
};
export function addDays(day:string,delta:number){
  const d=new Date(day+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+delta);return d.toISOString().slice(0,10);
}
export function parisMidnight(day:string){
  const base=Date.parse(day+'T00:00:00Z');
  const fmt=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Paris',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  const parts=fmt.formatToParts(new Date(base));
  return new Date(base-(Number(parts.find(x=>x.type==='hour')?.value)*60+Number(parts.find(x=>x.type==='minute')?.value))*60000).toISOString();
}
const aliases:Record<string,string>={english_coach:'english',english:'english',agenda:'agenda',calendar:'agenda',assistant:'assistant',memoire:'memoire',memory:'memoire',emails:'emails',email:'emails',courrier:'courrier',mail:'courrier',reunions:'reunions',reunion:'reunions',depenses:'depenses',expenses:'depenses',taches:'taches',tasks:'taches'};
export const labels:Record<string,string>={english:'English Coach',agenda:'Agenda',assistant:'Assistant H+',memoire:'Mémoire',emails:'E-mails',courrier:'Courrier',reunions:'Réunions',depenses:'Notes de frais',taches:'Tâches',other:'Autres modules',unknown:'Non attribué'};
export function moduleFor(row:UsageRow){
  const s=String(row.service||'').toLowerCase();
  if(s.startsWith('english:'))return 'english';
  if(row.module)return aliases[row.module.toLowerCase()]||'other';
  const prefix=s.split(':')[0];return s.includes(':')&&aliases[prefix]?aliases[prefix]:'unknown';
}
type Category='measured'|'estimated'|'historical'|'provisional';
export type Amount={measured:number;estimated:number;historical:number;provisional:number;total:number;raw:number;calls:number;zero:number;unpriced:number;tokens:number};
const fresh=():Amount=>({measured:0,estimated:0,historical:0,provisional:0,total:0,raw:0,calls:0,zero:0,unpriced:0,tokens:0});
const amountOf=(r:UsageRow)=>Number(r.cost_estimate);
const isLegacy=(r:UsageRow)=>/^english:rt-(reserve|settle):/.test(r.service);
const included=(r:UsageRow)=> (r.cost_kind==null||r.cost_kind==='measured'||r.cost_kind==='estimated')&&Number.isFinite(amountOf(r))&&!(r.provider==='hippocampe'&&amountOf(r)===0);
function classify(r:UsageRow):Category{
  if(isLegacy(r)||/^english:sweep(?:-reversal)?:/.test(r.service))return 'provisional';
  if(r.cost_kind==='measured')return 'measured';
  if(r.cost_kind==='estimated'&&(r.feature==='usage_priced_v1'||r.service.startsWith('english:')))return 'estimated';
  return 'historical';
}
function add(a:Amount,r:UsageRow,category:Category){
  const n=amountOf(r);a[category]+=n;
  if(category!=='provisional')a.total+=n;
  a.calls++;if(n===0)a.zero++;if(r.feature==='usage_unpriced_v1'||(n===0&&r.service==='audio/transcriptions'))a.unpriced++;
  a.tokens+=Number(r.tokens_used)||0;
}
function serviceLabel(r:UsageRow):string{
  const s=r.service.toLowerCase();
  if(isLegacy(r))return 'Réservation ou régularisation vocale non rapprochée';
  if(s==='english:rt-reconciled')return 'Conversation vocale rapprochée';
  if(/^english:sweep(?:-reversal)?:/.test(s))return 'Provision vocale / régularisation';
  if(s.startsWith('english:')){
    const f=s.split(':')[1];const names:Record<string,string>={realtime:'Conversation vocale',conversation:'Conversation vocale',report:'Bilan',quiz:'Quiz',stt:'Transcription',tts:'Lecture audio',chat:'Conversation IA'};
    return names[f]||'Opération English Coach';
  }
  const names:Record<string,string>={'responses':'Requête IA','chat/completions':'Conversation IA','embeddings':'Indexation','audio/transcriptions':'Transcription','vision_ocr':'OCR Vision','agenda:question':'Question agenda'};
  return names[s]||'Autre opération';
}
type Detail={module:string;service:string;provider:string;model:string|null;amount:Amount};
type Day={date:string;total:Amount;modules:Record<string,Amount>;details:Record<string,Detail>};
export function dailyReport(rows:UsageRow[],from:string,to:string){
  const total=fresh(),days:Record<string,Day>={},modules:Record<string,Amount>={};
  for(let d=from;d<=to;d=addDays(d,1))days[d]={date:d,total:fresh(),modules:{},details:{}};
  const valid=rows.filter(included);
  // Raw ledger always remains visible. Reconciliation may move a historical
  // reservation to the day of settlement, but never changes stored data.
  for(const r of valid){const day=days[parisDay(new Date(r.created_at))];if(!day)continue;const n=amountOf(r);day.total.raw+=n;total.raw+=n;(modules[moduleFor(r)]??=fresh()).raw+=n;(day.modules[moduleFor(r)]??=fresh()).raw+=n;}
  function record(r:UsageRow){
    const day=days[parisDay(new Date(r.created_at))];if(!day)return;
    const m=moduleFor(r),cat=classify(r),service=serviceLabel(r);
    const provider=r.provider==='openai'?'OpenAI':r.provider==='google'?'Google':'Autre';
    const model=r.model&&/^[a-zA-Z0-9._-]{1,100}$/.test(r.model)?r.model:null;
    const id=JSON.stringify([m,service,provider,model,cat]);
    const entry=day.details[id]??={module:m,service,provider,model,amount:fresh()};
    add(total,r,cat);add(day.total,r,cat);add(modules[m]??=fresh(),r,cat);add(day.modules[m]??=fresh(),r,cat);add(entry.amount,r,cat);
  }
  // Old English Coach ledger: reserve + settle(delta) == one final cost.
  // Never count unresolved or duplicate reservations as spending. All sides
  // are loaded even when one side is outside the chosen date range.
  const pairs=new Map<string,UsageRow[]>();
  for(const r of valid){
    const match=r.service.match(/^english:rt-(?:reserve|settle):(.+)$/);
    if(match){const p=pairs.get(match[1])||[];p.push(r);pairs.set(match[1],p);}else record(r);
  }
  for(const group of pairs.values()){
    const reserve=group.filter(r=>r.service.startsWith('english:rt-reserve:'));
    const settle=group.filter(r=>r.service.startsWith('english:rt-settle:'));
    const net=group.reduce((sum,r)=>sum+amountOf(r),0);
    if(reserve.length===1&&settle.length===1&&net>=-0.000001){
      record({...settle[0],service:'english:rt-reconciled',cost_kind:null,cost_estimate:Math.max(0,net)});
    }else for(const r of group)record(r);
  }
  return {total,days:Object.values(days).map(d=>({...d,details:Object.values(d.details)})),modules,labels};
}
export type DailyReport=ReturnType<typeof dailyReport>;
