// Dates civiles françaises, fin exclusive (jour de reprise). Affichage uniquement.
export type SchoolZone='A'|'B'|'C'|'none';
export type SchoolHoliday={start:string;end:string;label:string};
export function schoolZone(value:unknown):SchoolZone{return value==='A'||value==='C'||value==='none'?value:'B';}
export const SCHOOL_SOURCE='https://www.education.gouv.fr/calendrier-scolaire-toutes-les-dates-des-cours-et-des-vacances-100148';
const p=(start:string,end:string,label:string):SchoolHoliday=>({start,end,label});
const common=[
 p('2026-10-17','2026-11-02','Toussaint'),p('2026-12-19','2027-01-04','Noël'),
 p('2027-05-07','2027-05-08','Pont de l’Ascension'),p('2027-07-03','2027-09-02','Été'),
 p('2028-05-25','2028-05-29','Pont de l’Ascension'),
 p('2027-10-23','2027-11-08','Toussaint'),p('2027-12-18','2028-01-03','Noël'),
];
// Published official 2026–27 and 2027–28 calendars. Summer 2028 awaits its next rentrée.
const byZone:Record<Exclude<SchoolZone,'none'>,SchoolHoliday[]>={
 A:[p('2027-02-13','2027-03-01','Hiver'),p('2027-04-10','2027-04-26','Printemps'),p('2028-02-19','2028-03-06','Hiver'),p('2028-04-22','2028-05-09','Printemps')],
 B:[p('2027-02-20','2027-03-08','Hiver'),p('2027-04-17','2027-05-03','Printemps'),p('2028-02-05','2028-02-21','Hiver'),p('2028-04-08','2028-04-24','Printemps')],
 C:[p('2027-02-06','2027-02-22','Hiver'),p('2027-04-03','2027-04-19','Printemps'),p('2028-02-12','2028-02-28','Hiver'),p('2028-04-15','2028-05-02','Printemps')],
};
export function publishedSchoolHolidays(zone:SchoolZone):SchoolHoliday[]{return zone==='none'?[]:[...common,...byZone[zone]].sort((a,b)=>a.start.localeCompare(b.start));}
export function schoolHolidayOn(day:string,periods:readonly SchoolHoliday[]){return periods.find(p=>p.start<=day&&day<p.end);}
export function schoolHolidayIcon(label:string):string{
 const name=label.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 if(name.includes('toussaint'))return '🍄';
 if(name.includes('noel'))return '🎅';
 if(name.includes('hiver'))return '⛷️';
 if(name.includes('printemps'))return '🐣';
 if(name.includes('ascension'))return '✈️';
 if(/\bete\b/.test(name))return '🏖️';
 return '🗓️';
}
export function readSchoolRecords(records:unknown):SchoolHoliday[]{
 if(!Array.isArray(records))return [];
 const date=(v:unknown)=>{if(typeof v!=='string'||!Number.isFinite(Date.parse(v)))return '';const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(v));return ['year','month','day'].map(k=>parts.find(p=>p.type===k)?.value).join('-');};
 const rows=records.flatMap(r=>r&&typeof r==='object'&&typeof r.description==='string'?[{label:r.description as string,start:date(r.start_date),end:date(r.end_date)}]:[]).filter(r=>r.start);
 const entries:SchoolHoliday[]=[];
 for(const r of rows){
  if(/ascension/i.test(r.label)){
   if(r.end>=r.start){
    // The official dataset encodes a single school-free day with identical dates.
    const end=r.end===r.start?new Date(Date.parse(r.start)+86400000).toISOString().slice(0,10):r.end;
    entries.push(p(r.start,end,r.label));
   }
  }else if(/vacances/i.test(r.label)){
   if(/début.*été/i.test(r.label)){
    const rentrée=rows.filter(x=>/rentrée scolaire des élèves/i.test(x.label)&&x.start>r.start).sort((a,b)=>a.start.localeCompare(b.start))[0];
    if(rentrée&&Date.parse(rentrée.start)-Date.parse(r.start)<100*86400000)entries.push(p(r.start,rentrée.start,'Été'));
   }else if(r.end>r.start)entries.push(p(r.start,r.end,r.label));
  }
 }
 return [...new Map(entries.map(x=>[x.start+'|'+x.end,x])).values()].sort((a,b)=>a.start.localeCompare(b.start));
}
