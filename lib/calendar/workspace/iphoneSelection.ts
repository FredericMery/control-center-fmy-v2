import { BridgeError } from './iphoneSyncModel';
import { receivedAfter } from './iphoneSelectionClient';
export type { IPhoneSelection,SelectionStatus } from './iphoneSelectionClient';
import type { IPhoneSelection,SelectionStatus } from './iphoneSelectionClient';

// The iPhone bridge intentionally never identifies event titles or calendar names.
// This label is explicitly supplied and confirmed by the signed-in user.
export function calendarName(value:unknown):string {
  if(typeof value!=='string'||!value.trim()||value.trim().length>100||/[\u0000-\u001f\u007f]/.test(value))throw new BridgeError('Indique le nom exact du calendrier (100 caractères maximum).');
  return value.trim();
}
function validTimestamp(value:unknown):value is string {
  return typeof value==='string'&&value.length<=32&&Number.isFinite(Date.parse(value));
}
export function readSelection(value:unknown):IPhoneSelection|null {
  if(!value||typeof value!=='object')return null;
  const v=value as Record<string,unknown>;
  if(!validTimestamp(v.confirmedAt)||!validTimestamp(v.receipt))return null;
  try{return {name:calendarName(v.name),confirmedAt:v.confirmedAt,receipt:v.receipt};}catch{return null;}
}
export function confirmSelection(input:unknown,status:SelectionStatus,now=Date.now()):IPhoneSelection {
  if(!input||typeof input!=='object'||Array.isArray(input))throw new BridgeError('Choix du calendrier manquant.');
  const v=input as Record<string,unknown>;
  const name=calendarName(v.name);
  if(v.confirmed!==true||!validTimestamp(v.after)||!validTimestamp(v.receipt)||!receivedAfter(status,v.after)||status.lastSync!==v.receipt)throw new BridgeError('Il faut une nouvelle réception validée et ta confirmation du calendrier. Actualise le statut.',409);
  return {name,receipt:v.receipt,confirmedAt:new Date(now).toISOString()};
}
