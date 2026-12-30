import {localDay,isExtendedEvent,type WorkspaceEvent} from './model';
export const EVENT_LANES=3;
export type WeekSegment={event:WorkspaceEvent;from:number;to:number;lane:number;continuesBefore:boolean;continuesAfter:boolean};
export function weekLayout(days:readonly string[],events:readonly WorkspaceEvent[],zone:string,limit=EVENT_LANES){
  const spans=events.flatMap(event=>{
    const start=Date.parse(event.start),end=Date.parse(event.end);
    if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start||!days.length)return [];
    const first=localDay(event.start,zone),last=localDay(new Date(end-1),zone);
    const from=days.findIndex(day=>day>=first&&day<=last);
    if(from<0)return [];
    let to=from;while(to+1<days.length&&days[to+1]<=last)to++;
    return [{event,from,to,continuesBefore:first<days[0],continuesAfter:last>days[days.length-1]}];
  }).sort((a,b)=>Number(isExtendedEvent(b.event,zone))-Number(isExtendedEvent(a.event,zone))||a.from-b.from||a.event.start.localeCompare(b.event.start)||b.to-a.to||a.event.id.localeCompare(b.event.id));
  const laneEnds=Array.from({length:limit},()=>Array<boolean>(days.length).fill(false));
  const visible:WeekSegment[]=[],overflow=days.map(()=>0),totals=days.map(()=>0);
  for(const span of spans){
    const lane=laneEnds.findIndex(used=>!used.slice(span.from,span.to+1).some(Boolean));
    for(let i=span.from;i<=span.to;i++){totals[i]++;if(lane<0)overflow[i]++;else laneEnds[lane][i]=true;}
    if(lane>=0)visible.push({...span,lane});
  }
  return {visible,overflow,totals};
}
