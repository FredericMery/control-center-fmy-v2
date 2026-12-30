export type UsageRow = {
  created_at: string;
  provider: string;
  service: string;
  module?: string | null;
  cost_kind?: string | null;
  cost_estimate: number | string | null;
  tokens_used: number | null;
};

const paris = new Intl.DateTimeFormat('en-CA', {timeZone:'Europe/Paris', year:'numeric', month:'2-digit', day:'2-digit'});
export const parisDay = (date: Date) => {
  const parts = paris.formatToParts(date);
  const p = (type: string) => parts.find(x => x.type === type)?.value;
  return p('year')+'-'+p('month')+'-'+p('day');
};
export function addDays(day: string, delta: number): string {
  const d = new Date(day+'T12:00:00Z');
  d.setUTCDate(d.getUTCDate()+delta);
  return d.toISOString().slice(0,10);
}
// Paris midnight converted to UTC, including summer/winter time.
export function parisMidnight(day: string): string {
  const base = Date.parse(day+'T00:00:00Z');
  const fmt = new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Paris',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  const parts = fmt.formatToParts(new Date(base));
  const h = Number(parts.find(x=>x.type==='hour')?.value);
  const m = Number(parts.find(x=>x.type==='minute')?.value);
  return new Date(base - (h*60+m)*60000).toISOString();
}
const aliases: Record<string,string> = {
  english_coach:'english', english:'english', agenda:'agenda', calendar:'agenda',
  assistant:'assistant', memoire:'memoire', memory:'memoire', emails:'emails', email:'emails',
  courrier:'courrier', mail:'courrier', reunions:'reunions', reunion:'reunions',
  depenses:'depenses', expenses:'depenses', taches:'taches', tasks:'taches',
};
export const labels: Record<string,string> = {
  english:'English Coach', agenda:'Agenda', assistant:'Assistant H+',
  memoire:'Mémoire', emails:'E-mails', courrier:'Courrier', reunions:'Réunions',
  depenses:'Notes de frais', taches:'Tâches', other:'Autres modules', unknown:'Non attribué',
};
export function moduleFor(row: UsageRow): string {
  const service = String(row.service||'').toLowerCase();
  if (service.startsWith('english:')) return 'english'; // legacy reservations/adjustments keep their original group
  if (row.module) return aliases[row.module.toLowerCase()] || 'other';
  const prefix=service.split(':')[0];
  return service.includes(':') && aliases[prefix] ? aliases[prefix] : 'unknown';
}
type Amount = { measured: number; estimated: number; total: number; calls: number; zero: number; tokens: number };
const fresh = (): Amount => ({measured:0, estimated:0, total:0, calls:0, zero:0, tokens:0});
function add(a:Amount,row:UsageRow,amount:number){
  a.total+=amount;
  if(row.cost_kind==='measured') a.measured+=amount;
  else a.estimated+=amount;
  a.calls++;
  if(amount===0) a.zero++;
  a.tokens+=Number(row.tokens_used)||0;
}
export function dailyReport(rows:UsageRow[], from:string,to:string){
  const total=fresh(), days:Record<string,{date:string;total:Amount;modules:Record<string,Amount>}> = {}, modules:Record<string,Amount>={};
  for(let d=from;d<=to;d=addDays(d,1)) days[d]={date:d,total:fresh(),modules:{}};
  for(const row of rows){
    if(row.cost_kind!=null&&row.cost_kind!=='measured'&&row.cost_kind!=='estimated')continue;
    const date=parisDay(new Date(row.created_at)), day=days[date];
    if(!day)continue;
    const amount=Number(row.cost_estimate);
    if(!Number.isFinite(amount))continue;
    if(row.provider==='hippocampe'&&amount===0)continue; // internal action counts, not billed AI operations
    const key=moduleFor(row);
    add(total,row,amount); add(day.total,row,amount);
    add(modules[key]??=fresh(),row,amount); add(day.modules[key]??=fresh(),row,amount);
  }
  return {total,days:Object.values(days),modules,labels};
}
export type DailyReport=ReturnType<typeof dailyReport>;
