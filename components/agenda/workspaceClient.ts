import { getAuthHeaders } from '@/lib/auth/clientSession';
import type { WorkspaceData } from '@/lib/calendar/workspace/model';
export async function workspaceRequest(path:string,method='GET',body?:unknown){
  const res=await fetch(path,{method,headers:await getAuthHeaders(method!=='GET'),cache:'no-store',...(body!==undefined?{body:JSON.stringify(body)}:{})});
  const data=await res.json();
  if(!res.ok&&!data.requiresConfirmation)throw new Error(data.error||'Demande impossible.');
  return data;
}
export async function readWorkspace(range?:{start:string;end:string}):Promise<WorkspaceData&{googleConfigured:boolean}>{
  return workspaceRequest('/api/calendar/workspace'+(range?'?'+new URLSearchParams(range):''));
}
