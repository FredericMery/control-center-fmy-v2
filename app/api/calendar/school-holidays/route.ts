import {NextRequest,NextResponse} from 'next/server';
import {publishedSchoolHolidays,readSchoolRecords,type SchoolZone} from '@/lib/calendar/workspace/schoolHolidays';
const academy={A:'Lyon',B:'Aix-Marseille',C:'Paris'} as const;
export async function GET(req:NextRequest){
 const zone=req.nextUrl.searchParams.get('zone');
 if(zone!=='A'&&zone!=='B'&&zone!=='C')return NextResponse.json({error:'Zone invalide.'},{status:400});
 const fallback=publishedSchoolHolidays(zone as SchoolZone);
 try{
  const url=new URL('https://data.education.gouv.fr/api/explore/v2.1/catalog/datasets/fr-en-calendrier-scolaire/records');
  url.searchParams.set('where',`zones="Zone ${zone}" AND location="${academy[zone]}" AND start_date >= "2025-07-01"`);
  url.searchParams.set('limit','100');url.searchParams.set('order_by','start_date desc');
  const res=await fetch(url,{next:{revalidate:86400},signal:AbortSignal.timeout(6000)});
  if(!res.ok)throw new Error('Source indisponible');
  const data=await res.json();const periods=readSchoolRecords(data.results);
  if(!periods.length)throw new Error('Source vide');
  // The official published periods remain available, including summer with a known rentrée.
  const combined=[...periods,...fallback.filter(f=>!periods.some(p=>p.start===f.start))].sort((a,b)=>a.start.localeCompare(b.start));
  return NextResponse.json({periods:combined,source:'education'},{headers:{'Cache-Control':'public, max-age=3600, stale-while-revalidate=86400'}});
 }catch{return NextResponse.json({periods:fallback,source:'published'},{headers:{'Cache-Control':'public, max-age=300'}});}
}
