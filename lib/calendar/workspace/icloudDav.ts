import { XMLParser } from 'fast-xml-parser';
import { CalendarError } from './serverAuth';
import type { Credentials } from './icloudCredentials';
const ROOT='https://caldav.icloud.com/';
export function safeDavURL(value:string,base=ROOT):URL{
  const u=new URL(value,base);
  if(u.protocol!=='https:'||! /^(?:p\d+-)?caldav\.icloud\.com$/i.test(u.hostname)||u.port||u.username||u.password||u.search||u.hash)throw new CalendarError('Adresse iCloud non autorisée.',502);
  return u;
}
export function eventURL(value:string,calendar:string){
  const c=safeDavURL(calendar),u=safeDavURL(value,calendar),root=c.pathname.endsWith('/')?c.pathname:c.pathname+'/';
  const suffix=u.pathname.slice(root.length);
  if(u.origin!==c.origin||!u.pathname.startsWith(root)||!suffix||suffix.includes('/')||/%(?:2f|5c|00)/i.test(suffix)||!suffix.toLowerCase().endsWith('.ics'))throw new CalendarError('Rendez-vous iCloud invalide.',403);
  return u.href;
}
type Entry=Record<string,any>;
const arr=<T>(v:T|T[]|undefined):T[]=>v===undefined?[]:Array.isArray(v)?v:[v];
const txt=(v:unknown)=>typeof v==='string'?v:'';
function xml(s:string):Entry{
  if(/<!\s*(DOCTYPE|ENTITY)/i.test(s))throw new CalendarError('Réponse iCloud invalide.',502);
  return new XMLParser({removeNSPrefix:true,ignoreAttributes:false,parseTagValue:false,trimValues:false}).parse(s);
}
function responses(s:string){
  const d=xml(s);if(!d.multistatus)throw new CalendarError('Réponse iCloud illisible.',502);
  return arr<Entry>(d.multistatus.response).map(r=>({href:txt(r.href),props:Object.assign({},...arr<Entry>(r.propstat).filter(x=>/\s200\s/.test(txt(x.status))).map(x=>x.prop||{})) as Entry}));
}
function esc(s:string){return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;');}
export function dav(credentials:Credentials){
  const auth='Basic '+Buffer.from(credentials.email+':'+credentials.password).toString('base64');
  async function request(url:string,method:string,body?:string,headers:Record<string,string>={}){
    let u=safeDavURL(url);
    for(let i=0;i<4;i++){
      const r=await fetch(u,{method,body,headers:{Authorization:auth,...headers},redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(12000)});
      if([301,302,307,308].includes(r.status)){
        const loc=r.headers.get('location');if(!loc)break;
        // Never replay mutations to a different resource.
        if(['PUT','DELETE'].includes(method))throw new CalendarError('Adresse iCloud modifiée. Actualise ton agenda.',409);
        u=safeDavURL(loc,u.href);continue;
      }
      if(!r.ok)throw new CalendarError([401,403].includes(r.status)?'Accès iCloud refusé. Vérifie le mot de passe spécifique et les droits.':r.status===412?'Le rendez-vous a changé. Actualise ton agenda.':r.status===404?'Rendez-vous ou calendrier iCloud introuvable.':'Le service iCloud ne répond pas correctement.',[401,403].includes(r.status)?403:r.status===412?409:r.status===404?404:502);
      const reader=r.body?.getReader(),chunks:Uint8Array[]=[];let size=0;
      if(reader){for(;;){const x=await reader.read();if(x.done)break;size+=x.value.byteLength;if(size>8*1024*1024){await reader.cancel();throw new CalendarError('Calendrier iCloud trop volumineux.',502);}chunks.push(x.value);}}
      return {url:u.href,text:Buffer.concat(chunks).toString('utf8'),etag:r.headers.get('etag')};
    }
    throw new CalendarError('Redirection iCloud invalide.',502);
  }
  async function propfind(url:string,depth:string,props:string){
    const r=await request(url,'PROPFIND','<?xml version="1.0"?><d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:a="http://apple.com/ns/ical/"><d:prop>'+props+'</d:prop></d:propfind>',{Depth:depth,'Content-Type':'application/xml; charset=utf-8'});
    return {url:r.url,rows:responses(r.text)};
  }
  async function discover(){
    const root=await propfind(ROOT,'0','<d:current-user-principal/>');
    const principal=root.rows.map(x=>txt(x.props['current-user-principal']?.href)).find(Boolean);
    if(!principal)throw new CalendarError('Compte iCloud non reconnu.',502);
    const p=await propfind(safeDavURL(principal,root.url).href,'0','<c:calendar-home-set/>');
    const home=p.rows.map(x=>txt(x.props['calendar-home-set']?.href)).find(Boolean);
    if(!home)throw new CalendarError('Aucun espace calendrier iCloud trouvé.',502);
    const h=await propfind(safeDavURL(home,p.url).href,'1','<d:resourcetype/><d:displayname/><d:current-user-privilege-set/><c:supported-calendar-component-set/><a:calendar-color/>');
    return h.rows.filter(x=>x.href&&x.props.resourcetype&&'calendar' in x.props.resourcetype).filter(x=>{
      const supported=x.props['supported-calendar-component-set']?.comp;
      return !supported||arr<Entry>(supported).some(v=>v['@_name']==='VEVENT');
    }).map(x=>{
      const privileges=arr<Entry>(x.props['current-user-privilege-set']?.privilege).map(v=>Object.keys(v||{})).flat();
      const writable=privileges.includes('all')||privileges.includes('write')||(privileges.includes('write-content')&&privileges.includes('bind')&&privileges.includes('unbind'));
      let href=safeDavURL(x.href,h.url).href;if(!href.endsWith('/'))href+='/';
      return {href,label:txt(x.props.displayname)||'Calendrier iCloud',color:txt(x.props['calendar-color']),writable};
    });
  }
  async function list(calendar:string,start:string,end:string){
    const stamp=(x:string)=>new Date(x).toISOString().replace(/[-:]|\.\d{3}/g,'');
    const r=await request(calendar,'REPORT','<?xml version="1.0"?><c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><d:getetag/><c:calendar-data><c:expand start="'+esc(stamp(start))+'" end="'+esc(stamp(end))+'"/></c:calendar-data></d:prop><c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT"><c:time-range start="'+esc(stamp(start))+'" end="'+esc(stamp(end))+'"/></c:comp-filter></c:comp-filter></c:filter></c:calendar-query>',{Depth:'1','Content-Type':'application/xml; charset=utf-8'});
    return responses(r.text).map(x=>{
      if(!x.href||typeof x.props['calendar-data']!=='string')throw new CalendarError('Lecture iCloud incomplète.',502);
      return {href:eventURL(safeDavURL(x.href,r.url).href,calendar),ical:x.props['calendar-data'],etag:txt(x.props.getetag)||null};
    });
  }
  return {request,discover,list};
}
