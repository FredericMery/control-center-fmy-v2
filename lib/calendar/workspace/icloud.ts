import ICAL from 'ical.js';
import { randomUUID } from 'node:crypto';
import { CalendarError } from './serverAuth';
import { calendarKey,overlaps,wallTime,pastelAccent,eventMatchesDraft,type CalendarChoice,type EventDraft,type WorkspaceEvent } from './model';
import { dav,eventURL } from './icloudDav';
import { openCredentials } from './icloudCredentials';
import type { CalendarSource } from '@/lib/calendar/types';
function stamp(t:ICAL.Time,zone:string){
  if(t.isDate||t.zone===ICAL.Timezone.localTimezone){
    if(t.isDate)return wallTime(t.toString().slice(0,10),'00:00',zone);
    const s=t.toString();return new Date(Date.parse(wallTime(s.slice(0,10),s.slice(11,16),zone))+t.second*1000).toISOString();
  }
  return t.toJSDate().toISOString();
}
function simple(c:ICAL.Component){
  return !['rrule','rdate','exdate','recurrence-id','attendee','organizer'].some(p=>c.hasProperty(p))&&!(c.getFirstPropertyValue('dtstart') instanceof ICAL.Time && (c.getFirstPropertyValue('dtstart') as ICAL.Time).isDate);
}
function parse(ical:string,fn:(root:ICAL.Component)=>WorkspaceEvent[]){
  const root=new ICAL.Component(ICAL.parse(ical));
  if(root.name!=='vcalendar')throw new CalendarError('Calendrier iCloud illisible.',502);
  const old=new Map<string,ICAL.Timezone|undefined>();
  try{
    for(const z of root.getAllSubcomponents('vtimezone')){
      const id=String(z.getFirstPropertyValue('tzid'));if(!old.has(id))old.set(id,ICAL.TimezoneService.get(id));
      ICAL.TimezoneService.register(new ICAL.Timezone({component:z,tzid:id}));
    }
    return fn(root);
  }finally{for(const [id,z] of old){ICAL.TimezoneService.remove(id);if(z)ICAL.TimezoneService.register(z);}}
}
export function mapResource(ical:string,href:string,etag:string|null,cal:CalendarChoice,zone:string,start?:string,end?:string){
  return parse(ical,root=>{
    const components=root.getAllSubcomponents('vevent'),result:WorkspaceEvent[]=[];
    const mapped=new Set<string>();
    const add=(e:ICAL.Event,fromTime:ICAL.Time,toTime:ICAL.Time,occurrence:string,recurring:boolean)=>{
      if(String(e.component.getFirstPropertyValue('status')).toUpperCase()==='CANCELLED')return;
      if(!fromTime||!toTime)throw new CalendarError('Date iCloud manquante.',502);
      // A TZID unknown to ical.js must not silently become the user's timezone.
      const tzid=e.component.getFirstProperty('dtstart')?.getParameter('tzid');
      const localZone=typeof tzid==='string'&&fromTime.zone===ICAL.Timezone.localTimezone?tzid:zone;
      const endTzid=e.component.getFirstProperty('dtend')?.getParameter('tzid');
      const endZone=typeof endTzid==='string'&&toTime.zone===ICAL.Timezone.localTimezone?endTzid:localZone;
      const from=stamp(fromTime,localZone),to=stamp(toTime,endZone);
      if(start&&end&&!overlaps(from,to,start,end))return;
      const id=cal.key+':'+href+(occurrence?':'+occurrence:'');
      if(mapped.has(id))return;mapped.add(id);
      result.push({id,calendarKey:cal.key,remoteId:href,version:etag,title:e.summary||'Sans titre',start:from,end:to,allDay:fromTime.isDate,blocking:String(e.component.getFirstPropertyValue('transp')).toUpperCase()!=='TRANSPARENT',location:e.location||'',description:e.description||'',editable:cal.writable&&Boolean(etag)&&!recurring&&components.length===1&&simple(e.component),provider:'icloud'});
    };
    const masters=components.filter(c=>c.hasProperty('rrule')||c.hasProperty('rdate'));
    if(masters.length){
      if(!start||!end||masters.length!==1)throw new CalendarError('Cette série iCloud doit être gérée dans son calendrier d’origine.',403);
      const master=masters[0],exceptions=components.filter(c=>c.hasProperty('recurrence-id'));
      if(exceptions.some(c=>c.getFirstProperty('recurrence-id')?.getParameter('range'))||components.some(c=>c!==master&&!c.hasProperty('recurrence-id')))throw new CalendarError('Série iCloud complexe non vérifiée.',502);
      const e=new ICAL.Event(master,{exceptions,strictExceptions:true});
      if(!e.startDate||!e.endDate)throw new CalendarError('Date iCloud manquante.',502);
      const iterator=e.iterator();let finished=false;
      for(let i=0;i<100000;i++){
        const next=iterator.next();if(!next){finished=true;break;}
        const tzid=master.getFirstProperty('dtstart')?.getParameter('tzid');
        if(Date.parse(stamp(next,typeof tzid==='string'?tzid:zone))>=Date.parse(end)){finished=true;break;}
        const d=e.getOccurrenceDetails(next);add(d.item,d.startDate,d.endDate,String(next),true);
      }
      if(!finished)throw new CalendarError('Série iCloud trop volumineuse pour être vérifiée.',502);
      // Detached overrides can be moved into the requested period from outside it.
      for(const c of exceptions){const x=new ICAL.Event(c);add(x,x.startDate,x.endDate,String(c.getFirstPropertyValue('recurrence-id')),true);}
    }else{
      for(const c of components){
        const e=new ICAL.Event(c),recurrence=c.getFirstPropertyValue('recurrence-id');
        add(e,e.startDate,e.endDate,recurrence?String(recurrence):'',Boolean(recurrence));
      }
    }
    return result;
  });
}
function replace(c:ICAL.Component,d:EventDraft,create:boolean){
  c.updatePropertyWithValue('summary',d.title);c.removeAllProperties('dtstart');c.addPropertyWithValue('dtstart',ICAL.Time.fromJSDate(new Date(d.start),true));c.removeAllProperties('duration');c.removeAllProperties('dtend');c.addPropertyWithValue('dtend',ICAL.Time.fromJSDate(new Date(d.end),true));c.updatePropertyWithValue('location',d.location||'');
  c.updatePropertyWithValue('dtstamp',ICAL.Time.fromJSDate(new Date(),true));
  if(create||d.description!==undefined)c.updatePropertyWithValue('description',d.description||'');
  if(!create){c.updatePropertyWithValue('last-modified',ICAL.Time.fromJSDate(new Date(),true));c.updatePropertyWithValue('sequence',Number(c.getFirstPropertyValue('sequence')||0)+1);}
}
export function icloudClient(source:CalendarSource){
  if(!source.access_token)throw new CalendarError('Reconnecte iCloud.',409);
  const client=dav(openCredentials(source.user_id,source.access_token));
  return {
    async listCalendars():Promise<CalendarChoice[]>{
      const rows=await client.discover();return rows.map(c=>({key:calendarKey(source.id,c.href),sourceId:source.id,calendarId:c.href,provider:'icloud',label:c.label,writable:c.writable,primary:false,color:pastelAccent(c.color,'icloud',c.label)}));
    },
    async list(cal:CalendarChoice,start:string,end:string,zone:string){
      const rows=await client.list(cal.calendarId!,start,end);return rows.flatMap(r=>mapResource(r.ical,r.href,r.etag,cal,zone,start,end));
    },
    async mutate(action:'create'|'update'|'delete',cal:CalendarChoice,draft:EventDraft|null,remoteId:string|null,version:string|null,zone:string){
      if(!cal.writable)throw new CalendarError('Calendrier iCloud en lecture seule.',403);
      if(action==='create'){
        const id=draft!.requestId||randomUUID(),href=eventURL(id+'.ics',cal.calendarId!),root=new ICAL.Component('vcalendar'),e=new ICAL.Component('vevent');
        root.addPropertyWithValue('version','2.0');root.addPropertyWithValue('prodid','-//H+//Agenda//FR');e.addPropertyWithValue('uid',id);replace(e,draft!,true);root.addSubcomponent(e);
        try{
          await client.request(href,'PUT',root.toString(),{'Content-Type':'text/calendar; charset=utf-8','If-None-Match':'*'});
        }catch(error){
          // A retry after a lost response must not create another resource.
          if(!(error instanceof CalendarError)||error.status!==409)throw error;
        }
        const saved=await client.request(href,'GET');
        const found=mapResource(saved.text,href,saved.etag,cal,zone);
        const uid=new ICAL.Component(ICAL.parse(saved.text)).getFirstSubcomponent('vevent')?.getFirstPropertyValue('uid');
        if(uid!==id||found.length!==1||!eventMatchesDraft(found[0],draft!))throw new CalendarError('Ce rendez-vous existe déjà mais a changé. Actualise ton agenda avant de réessayer.',409);
        return found[0];
      }
      if(!remoteId||!version)throw new CalendarError('Rendez-vous iCloud invalide.');
      const href=eventURL(remoteId,cal.calendarId!),current=await client.request(href,'GET');
      const events=mapResource(current.text,href,current.etag,cal,zone);
      if(events.length!==1||!events[0].editable)throw new CalendarError('Cet événement doit être modifié dans son calendrier d’origine.',403);
      if(!current.etag||current.etag!==version)throw new CalendarError('Le rendez-vous a changé. Actualise ton agenda.',409);
      if(action==='delete'){await client.request(href,'DELETE',undefined,{'If-Match':version});return null;}
      const root=new ICAL.Component(ICAL.parse(current.text)),e=root.getFirstSubcomponent('vevent')!;
      replace(e,draft!,false);
      const r=await client.request(href,'PUT',root.toString(),{'Content-Type':'text/calendar; charset=utf-8','If-Match':version});
      const saved=r.etag?{text:root.toString(),etag:r.etag}:await client.request(href,'GET');
      return mapResource(saved.text,href,saved.etag,cal,zone)[0];
    }
  };
}
