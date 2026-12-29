import { createCipheriv,createDecipheriv,randomBytes,hkdfSync } from 'node:crypto';
import type { CalendarSource } from '@/lib/calendar/types';
export const ICLOUD_ADAPTER='icloud-caldav-v1';
export function isICloudSource(source:CalendarSource){return source.provider==='manual'&&source.metadata?.adapter===ICLOUD_ADAPTER;}
export function isLiveSource(source:CalendarSource){return source.provider==='microsoft'||source.provider==='google'||isICloudSource(source);}
export type Credentials={email:string;password:string};
function key(){
  const secret=process.env.CALENDAR_CREDENTIAL_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY;
  if(!secret||secret.length<32)throw new Error('Missing encryption key');
  return Buffer.from(hkdfSync('sha256',secret,'H+ calendar credentials',ICLOUD_ADAPTER,32));
}
export function sealCredentials(uid:string,value:Credentials){
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key(),iv);
  cipher.setAAD(Buffer.from(ICLOUD_ADAPTER+':'+uid));
  const body=Buffer.concat([cipher.update(JSON.stringify(value),'utf8'),cipher.final()]);
  return ['v1',iv.toString('base64url'),cipher.getAuthTag().toString('base64url'),body.toString('base64url')].join('.');
}
export function openCredentials(uid:string,secret:string):Credentials{
  const [v,iv,tag,body,...extra]=secret.split('.');
  if(v!=='v1'||!iv||!tag||!body||extra.length)throw new Error('Invalid credentials');
  const decipher=createDecipheriv('aes-256-gcm',key(),Buffer.from(iv,'base64url'));
  decipher.setAAD(Buffer.from(ICLOUD_ADAPTER+':'+uid));decipher.setAuthTag(Buffer.from(tag,'base64url'));
  return JSON.parse(Buffer.concat([decipher.update(Buffer.from(body,'base64url')),decipher.final()]).toString('utf8'));
}
