import { getAuthHeaders } from '@/lib/auth/clientSession';
import type { WorkspaceData } from '@/lib/calendar/workspace/model';
import { usesNativeCalendar,nativeRead,nativeMutate,saveNativePreferences,answerNative } from './nativeCalendar';
async function webRequest(path:string,method='GET',body?:unknown){
  const res=await fetch(path,{method,headers:await getAuthHeaders(method!=='GET'),cache:'no-store',...(body!==undefined?{body:JSON.stringify(body)}:{})});
  const data=await res.json();
  if(!res.ok&&!data.requiresConfirmation)throw new Error(data.error||'Demande impossible.');
  return data;
}
export async function workspaceRequest(path:string,method='GET',body?:unknown){
  if(usesNativeCalendar()){
    if(path==='/api/calendar/workspace'&&method==='POST')return nativeMutate(body as Record<string,unknown>);
    if(path==='/api/calendar/workspace'&&method==='PATCH'){
      const data=await nativeRead();
      if(!data.native?.authorized)throw new Error('Autorisation Calendrier requise.');
      return saveNativePreferences(body,{...data,native:data.native});
    }
    if(path==='/api/calendar/workspace/ask'&&method==='POST'){
      const question=String((body as Record<string,unknown>)?.prompt||'').trim();
      return answerNative(question,deviceTimezone=>webRequest(path,'POST',{prompt:question,interpretOnly:true,deviceTimezone}));
    }
  }
  return webRequest(path,method,body);
}
export async function readWorkspace(range?:{start:string;end:string}):Promise<WorkspaceData&{googleConfigured:boolean}>{
  if(usesNativeCalendar())return nativeRead(range);
  return webRequest('/api/calendar/workspace'+(range?'?'+new URLSearchParams(range):''));
}
