import { addDay, localDay,wallTime,validRange } from './model';
export type Intent={kind:'list'|'free'|'create'|'search'|'unknown';from:string;to:string;duration:number;query:string;title:string;start:string|null};
export function fallbackIntent(prompt:string,zone:string,now=new Date()):Intent{
  const p=prompt.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
  const today=localDay(now,zone);
  let day=today,days=1;
  if(/apres.demain/.test(p))day=addDay(today,2);
  else if(/demain/.test(p))day=addDay(today,1);
  else if(/hier/.test(p))day=addDay(today,-1);
  else if(/semaine prochaine/.test(p)){const wd=new Date(today+'T12:00Z').getUTCDay();day=addDay(today,8-(wd||7));days=7;}
  else if(/semaine/.test(p))days=7;
  else if(/ce mois/.test(p)){day=today.slice(0,7)+'-01';const d=new Date(day+'T12:00Z');d.setUTCMonth(d.getUTCMonth()+1);days=Math.round((d.getTime()-Date.parse(day+'T12:00Z'))/86400000);}
  else {const wd=['dimanche','lundi','mardi','mercredi','jeudi','vendredi','samedi'].findIndex(x=>p.includes(x));if(wd>=0){const cur=new Date(today+'T12:00Z').getUTCDay();day=addDay(today,(wd-cur+7)%7);}}
  let from=wallTime(day,/apres.midi/.test(p)?'12:00':'00:00',zone);
  let to=/matin/.test(p)?wallTime(day,'12:00',zone):wallTime(addDay(day,days),'00:00',zone);
  const m=p.match(/(?:pendant|durant|de|pour)\s+(\d+)\s*(h(?:eures?)?|min(?:utes?)?)(?:\s*(\d{2}))?/);
  const duration=m?Math.min(720,Math.max(5,Number(m[1])*(m[2].startsWith('h')?60:1)+Number(m[3]||0))):/une heure/.test(p)?60:30;
  let kind:Intent['kind']=/\b(planifie|cree|ajoute|bloque|programme|fixe)\b/.test(p)?'create':/\b(disponible|disponibilites|libre|creneau|creneaux)\b/.test(p)?'free':/\b(rendez.vous|rdv|agenda|planning|reunions?|journee|evenements)\b/.test(p)?'list':'unknown';
  const time=p.match(/(?:\ba\s*|\bvers\s*)(\d{1,2})\s*(?:h|:)(\d{2})?/);
  let start:null|string=null;
  if(time&&Number(time[1])<24&&Number(time[2]||0)<60)start=wallTime(day,time[1].padStart(2,'0')+':'+(time[2]||'00'),zone);
  if(kind==='create'&&!start)kind='free';
  if(kind==='free'&&start){from=start;to=new Date(Date.parse(start)+duration*60000).toISOString();}
  return {kind,from,to,duration,query:'',title:kind==='create'?prompt.slice(0,200):'Rendez-vous',start};
}
export function normalizeIntent(raw:unknown,zone:string,now:Date):Intent{
  if(!raw||typeof raw!=='object')throw new Error('Invalid intent');
  const x=raw as Record<string,unknown>,kind=String(x.kind) as Intent['kind'];
  if(!['list','free','create','search','unknown'].includes(kind))throw new Error('Invalid intent');
  if(typeof x.fromDay!=='string'||typeof x.toDay!=='string')throw new Error('Invalid range');
  const from=wallTime(x.fromDay,typeof x.fromTime==='string'?x.fromTime:'00:00',zone);
  const to=wallTime(x.toDay,typeof x.toTime==='string'?x.toTime:'00:00',zone);
  if(!validRange(from,to)||Math.abs(Date.parse(from)-now.getTime())>366*86400000)throw new Error('Invalid range');
  const duration=Number(x.duration);if(!Number.isInteger(duration)||duration<5||duration>720)throw new Error('Invalid duration');
  const start=kind==='create'&&typeof x.startDay==='string'&&typeof x.startTime==='string'?wallTime(x.startDay,x.startTime,zone):null;
  if(kind==='create'&&(!start||Date.parse(start)<Date.parse(from)||Date.parse(start)>=Date.parse(to)))throw new Error('Invalid appointment start');
  return {kind,from,to,duration,query:typeof x.query==='string'?x.query.slice(0,120):'',title:typeof x.title==='string'?x.title.slice(0,200):'',start};
}
