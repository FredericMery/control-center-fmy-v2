export type AgendaSetupObservation={
 status:{connected:boolean;pairPending:boolean;lastSync:string|null;selected:string[];activeSelectedCount?:number;coveredDays:number|null;horizonDays:number;cadenceObserved?:boolean;calendars:{lastCapture:string|null;review:boolean;stale:boolean}[]};
 dirty:boolean;
};
export function agendaSetupProgress({status:s,dirty}:AgendaSetupObservation,globalSaved:boolean){
 const connected=s.connected&&!s.pairPending;
 const active=s.activeSelectedCount??s.selected.length;
 const selected=connected&&active>0&&!dirty;
 const imported=selected&&!!s.lastSync&&s.calendars.length===active&&s.calendars.every(c=>!!c.lastCapture&&!c.review)&&s.coveredDays!==null&&s.coveredDays>=s.horizonDays;
 const automatic=imported&&s.cadenceObserved===true&&s.calendars.every(c=>!c.stale);
 return [
  {id:'connection',label:'Connexion',target:'agenda-setup-iphone',done:connected},
  {id:'first',label:'1re synchro',target:'agenda-setup-iphone',done:imported},
  {id:'global',label:'Réglages',target:'agenda-setup-global',done:selected&&globalSaved},
  {id:'auto',label:'Synchro auto',target:'agenda-setup-auto',done:automatic},
 ];
}
