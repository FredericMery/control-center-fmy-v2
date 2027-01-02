import { getValidMicrosoftAccessToken } from '@/lib/calendar/connectors/microsoft';
import type { CalendarSource } from '@/lib/calendar/types';
import { db, CalendarError } from './serverAuth';
import { isICloudSource } from "./icloudCredentials";
import { icloudClient } from "./icloud";
import { calendarKey, wallTime, pastelAccent, eventMatchesDraft, type CalendarChoice, type WorkspaceEvent, type EventDraft } from './model';
const GRAPH='https://graph.microsoft.com/v1.0', GOOGLE='https://www.googleapis.com/calendar/v3';
type RecordData=Record<string, any>; // external JSON, normalized at the boundary
export function googleConfigured(){return Boolean(process.env.GOOGLE_CALENDAR_CLIENT_ID&&process.env.GOOGLE_CALENDAR_CLIENT_SECRET&&process.env.GOOGLE_CALENDAR_REDIRECT_URI);}
async function googleToken(source:CalendarSource){
  if(source.access_token&&Date.parse(source.token_expires_at||'')>Date.now()+60000)return source.access_token;
  if(!googleConfigured()||!source.refresh_token)throw new CalendarError('Reconnecte Google Agenda dans les paramètres.',409);
  const r=await fetch('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({client_id:process.env.GOOGLE_CALENDAR_CLIENT_ID!,client_secret:process.env.GOOGLE_CALENDAR_CLIENT_SECRET!,refresh_token:source.refresh_token,grant_type:'refresh_token'}),cache:'no-store',signal:AbortSignal.timeout(10000)});
  const x=await r.json();if(!r.ok||!x.access_token)throw new CalendarError('Connexion Google expirée. Reconnecte le compte.',409);
  const {error}=await db.from('calendar_sources').update({access_token:x.access_token,token_expires_at:new Date(Date.now()+Number(x.expires_in||3600)*1000).toISOString(),refresh_token:x.refresh_token||source.refresh_token}).eq('id',source.id).eq('user_id',source.user_id);
  if(error)throw new CalendarError('Impossible de renouveler la connexion Google.',502);return String(x.access_token);
}
export async function providerClient(source:CalendarSource){
  if(isICloudSource(source))return icloudClient(source);
  if(source.provider!=='microsoft'&&source.provider!=='google')throw new CalendarError('Calendrier en lecture seule.',403);
  const ms=source.provider==='microsoft';
  const base=ms?GRAPH:GOOGLE;
  const token=ms?(await getValidMicrosoftAccessToken(source)).accessToken:await googleToken(source);
  const call=async(path:string,init:RequestInit={})=>{
    const url=new URL(path.startsWith('https://')?path:base+path);
    if(url.origin!==new URL(base).origin||!url.pathname.startsWith(new URL(base).pathname+'/'))throw new CalendarError('Adresse de calendrier invalide.',502);
    const r=await fetch(url,{...init,cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000),headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',...(ms?{Prefer:'outlook.timezone="UTC"'}:{}),...init.headers}});
    if(!r.ok)throw new CalendarError([409,412].includes(r.status)?'Le rendez-vous a changé. Actualise avant de le modifier.':r.status===401||r.status===403?'Accès calendrier refusé. Vérifie la connexion et les droits.':r.status===404?'Rendez-vous introuvable. Actualise ton agenda.':'Le service de calendrier ne répond pas correctement.',[409,412].includes(r.status)?409:r.status===404?404:502);
    return r.status===204?{}:await r.json() as RecordData;
  };
  const paged=async(path:string)=>{
    const rows:RecordData[]=[];let next=path;
    for(let i=0;next&&i<30;i++){
      const data=await call(next);const result=ms?data.value:data.items;if(Array.isArray(result))rows.push(...result);
      if(ms)next=typeof data['@odata.nextLink']==='string'?data['@odata.nextLink']:'';
      else if(data.nextPageToken){const u=new URL(base+path);u.searchParams.set('pageToken',String(data.nextPageToken));next=u.pathname.slice(new URL(base).pathname.length)+u.search;}
      else next='';
    }
    if(next)throw new CalendarError('Calendrier trop volumineux pour cette période.',502);return rows;
  };
  const listCalendars=async():Promise<CalendarChoice[]>=>{
    const rows=await paged(ms?'/me/calendars?$top=100&$select=id,name,canEdit,isDefaultCalendar,hexColor,color':'/users/me/calendarList?maxResults=250&showHidden=false');
    return rows.filter(x=>typeof x.id==='string'&&x.id).map(x=>({key:calendarKey(source.id,x.id),sourceId:source.id,calendarId:x.id,provider:source.provider,label:String(ms?x.name:x.summaryOverride||x.summary||'Google Agenda'),writable:ms?x.canEdit===true:['owner','writer'].includes(x.accessRole),primary:ms?Boolean(x.isDefaultCalendar):Boolean(x.primary),color:pastelAccent(ms?x.hexColor||x.color:x.backgroundColor,source.provider,String(ms?x.name:x.summaryOverride||x.summary||""))}));
  };
  const path=(calendar:CalendarChoice,id?:string)=> (ms?'/me/calendars/':'/calendars/')+encodeURIComponent(calendar.calendarId!)+'/events'+(id?'/'+encodeURIComponent(id):'');
  const map=(raw:RecordData,cal:CalendarChoice,zone:string):WorkspaceEvent|null=>{
    if(raw.isCancelled||raw.status==='cancelled'||typeof raw.id!=='string')return null;
    const allDay=ms?Boolean(raw.isAllDay):Boolean(raw.start?.date);
    const stamp=(v:RecordData|undefined)=>{
      if(!v)throw new Error('missing date');
      if(!ms&&v.date)return wallTime(String(v.date),'00:00',zone);
      const value=String(v.dateTime||'');
      // Microsoft Graph returns UTC when the Prefer header is set.
      return new Date(ms&&!/(Z|[+-]\d\d:\d\d)$/.test(value)?value+'Z':value).toISOString();
    };
    const recurring=ms?Boolean(raw.seriesMasterId||raw.recurrence||['occurrence','exception','seriesMaster'].includes(raw.type)):Boolean(raw.recurringEventId||raw.recurrence);
    const hasGuests=Array.isArray(raw.attendees)&&raw.attendees.length>0;
    const owned=ms?raw.isOrganizer===true:raw.organizer?.self===true;
    return {id:cal.key+':'+raw.id,calendarKey:cal.key,remoteId:raw.id,version:raw['@odata.etag']||raw.etag||raw.changeKey||null,title:String((ms?raw.subject:raw.summary)||'Sans titre'),start:stamp(raw.start),end:stamp(raw.end),allDay,blocking:ms?raw.showAs!=='free':raw.transparency!=='transparent',location:String(ms?raw.location?.displayName||'':raw.location||''),description:ms?String(raw.bodyPreview||''):String(raw.description||''),editable:cal.writable&&owned&&!recurring&&!hasGuests&&!allDay,provider:source.provider};
  };
  const list=async(cal:CalendarChoice,start:string,end:string,zone:string)=>{
    const query=new URLSearchParams(ms?{startDateTime:start,endDateTime:end,$top:'100'}:{timeMin:start,timeMax:end,singleEvents:'true',showDeleted:'false',maxResults:'250'});
    const rows=await paged(ms?'/me/calendars/'+encodeURIComponent(cal.calendarId!)+'/calendarView?'+query:path(cal)+'?'+query);
    return rows.map(x=>map(x,cal,zone)).filter((x):x is WorkspaceEvent=>x!==null);
  };
  const payload=(draft:EventDraft,create:boolean)=>ms?{subject:draft.title,start:{dateTime:draft.start.replace(/Z$/,''),timeZone:'UTC'},end:{dateTime:draft.end.replace(/Z$/,''),timeZone:'UTC'},location:{displayName:draft.location||''},...(create?{body:{contentType:'text',content:draft.description||''}}:{}),...(create&&draft.requestId?{transactionId:draft.requestId}: {})}:{summary:draft.title,start:{dateTime:draft.start},end:{dateTime:draft.end},location:draft.location||'',...(create||draft.description!==undefined?{description:draft.description||''}:{}),...(create&&draft.requestId?{id:draft.requestId.replace(/-/g,'')}: {})};
  const mutate=async(action:'create'|'update'|'delete',cal:CalendarChoice,draft:EventDraft|null,remoteId:string|null,version:string|null,zone:string)=>{
    if(!cal.writable)throw new CalendarError('Ce calendrier est en lecture seule.',403);
    if(action==='create'){
      let created:RecordData;
      try{created=await call(path(cal)+(ms?'':'?sendUpdates=none'),{method:'POST',body:JSON.stringify(payload(draft!,true))});}
      catch(error){
        if(ms||!draft!.requestId||!(error instanceof CalendarError)||error.status!==409)throw error;
        created=await call(path(cal,draft!.requestId.replace(/-/g,'')));
        const found=map(created,cal,zone);
        if(!found||!eventMatchesDraft(found,draft!))throw new CalendarError('Ce rendez-vous existe déjà mais a changé. Actualise ton agenda.',409);
      }
      const result=map(created,cal,zone);
      if(!result)throw new CalendarError('Création non confirmée. Actualise ton agenda.',502);
      return result;
    }
    if(!remoteId||remoteId.length>2048)throw new CalendarError('Rendez-vous invalide.');
    const current=await call(path(cal,remoteId)), event=map(current,cal,zone);
    if(!event?.editable)throw new CalendarError('Cet événement (invitation, série ou journée entière) doit être modifié dans son calendrier d’origine.',403);
    if(!version||event.version!==version)throw new CalendarError('Le rendez-vous a été modifié. Actualise puis réessaie.',409);
    const headers:Record<string,string>={};
    if(current['@odata.etag']||current.etag)headers['If-Match']=String(current['@odata.etag']||current.etag);
    if(action==='delete'){await call(path(cal,remoteId)+(ms?'':'?sendUpdates=none'),{method:'DELETE',headers});return null;}
    const updated=await call(path(cal,remoteId)+(ms?'':'?sendUpdates=none'),{method:'PATCH',headers,body:JSON.stringify(payload(draft!,false))});
    return map(updated,cal,zone);
  };
  return {listCalendars,list,mutate};
}
