'use client';
import {useEffect,useRef,useState} from 'react';
import {getAuthHeaders} from '@/lib/auth/clientSession';
import {clock,dateLabel} from '@/lib/calendar/workspace/model';
import {lookupCalls,voiceResult,VOICE_SECONDS,VOICE_MAX_LOOKUPS,type VoiceAnswer} from '@/lib/calendar/workspace/voice';
import styles from './AgendaExperience.module.css';
type Phase='ready'|'connecting'|'listening'|'thinking'|'speaking'|'ended';
type Props={ask:(prompt:string)=>Promise<VoiceAnswer>;onClose:()=>void;onFallback:()=>void;onPlan:(s:{start:string;end:string;title:string})=>void;zone:string;canPlan:boolean};
const endpoint='/api/calendar/workspace/voice';
type Connection={pc:RTCPeerConnection;dc:RTCDataChannel;stream:MediaStream|null;callId:string|null;headers:HeadersInit|null;timer:ReturnType<typeof setInterval>|null;deadline:number;lookups:number;seen:Set<string>;busy:boolean};
export default function AgendaRealtimeVoice({ask,onClose,onFallback,onPlan,zone,canPlan}:Props){
  const [phase,setPhase]=useState<Phase>('ready'),[error,setError]=useState(''),[seconds,setSeconds]=useState(VOICE_SECONDS),[slots,setSlots]=useState<VoiceAnswer['slots']>([]),[warning,setWarning]=useState('');
  const connection=useRef<Connection|null>(null),audio=useRef<HTMLAudioElement>(null),live=useRef(true),closeRef=useRef<HTMLButtonElement>(null),sheet=useRef<HTMLElement>(null);
  const props=useRef({ask,onClose,onFallback,onPlan,zone,canPlan});props.current={ask,onClose,onFallback,onPlan,zone,canPlan};
  function hangup(c:Connection){
    if(c.callId&&c.headers)void fetch(endpoint,{method:'POST',headers:c.headers,body:JSON.stringify({action:'stop',callId:c.callId}),keepalive:true}).catch(()=>{});
  }
  function clean(c:Connection){
    if(c.timer)clearInterval(c.timer);
    c.stream?.getTracks().forEach(t=>t.stop());
    c.dc.onopen=null;c.dc.onmessage=null;c.dc.onclose=null;c.dc.onerror=null;
    c.pc.ontrack=null;c.pc.onconnectionstatechange=null;
    c.dc.close();c.pc.close();if(audio.current){audio.current.pause();audio.current.srcObject=null;}
    hangup(c);
  }
  function stop(message=''){
    const c=connection.current;connection.current=null;
    if(c)clean(c);
    if(live.current){setPhase('ended');if(message)setError(message);}
  }
  useEffect(()=>{
    live.current=true;const previous=document.activeElement as HTMLElement|null;closeRef.current?.focus();
    const leave=()=>stop();const visibility=()=>{if(document.hidden&&connection.current)stop();};
    const key=(e:KeyboardEvent)=>{if(e.key==='Escape'){stop();props.current.onClose();}if(e.key==='Tab'&&sheet.current){const el=Array.from(sheet.current.querySelectorAll<HTMLElement>('button:not(:disabled)'));if(!el.length)return;if(e.shiftKey&&document.activeElement===el[0]){e.preventDefault();el[el.length-1].focus();}else if(!e.shiftKey&&document.activeElement===el[el.length-1]){e.preventDefault();el[0].focus();}}};
    window.addEventListener('pagehide',leave);document.addEventListener('visibilitychange',visibility);window.addEventListener('keydown',key);
    return()=>{live.current=false;const c=connection.current;connection.current=null;if(c)clean(c);window.removeEventListener('pagehide',leave);document.removeEventListener('visibilitychange',visibility);window.removeEventListener('keydown',key);previous?.focus();};
  },[]);
  const active=(c:Connection)=>live.current&&connection.current===c;
  function send(c:Connection,value:unknown){if(active(c)&&c.dc.readyState==='open')c.dc.send(JSON.stringify(value));}
  async function handle(c:Connection,data:string){
    if(!active(c))return;
    let e:any;try{e=JSON.parse(data);}catch{return;}
    if(e.type==='input_audio_buffer.speech_started'&&!c.busy)setPhase('listening');
    if(e.type==='input_audio_buffer.speech_stopped')setPhase('thinking');
    if(e.type==='output_audio_buffer.started'||e.type==='response.output_audio.delta'){c.stream?.getAudioTracks().forEach(t=>t.enabled=false);setPhase('speaking');}
    if((e.type==='output_audio_buffer.stopped'||e.type==='output_audio_buffer.cleared')&&!c.busy){c.stream?.getAudioTracks().forEach(t=>t.enabled=true);setPhase('listening');}
    if(e.type==='error'){stop('La conversation a été interrompue. Réessaie.');return;}
    if(e.type!=='response.done')return;
    if(e.response?.status==='failed'){stop('La réponse vocale a échoué. Réessaie.');return;}
    const calls=lookupCalls(e.response).filter(x=>!c.seen.has(x.callId));
    if(!calls.length){if(!c.busy&&(e.response?.status!=='completed'||!e.response?.output?.some((i:any)=>i.type==='message'&&i.content?.some((p:any)=>p.type==='output_audio'||p.type==='audio')))){c.stream?.getAudioTracks().forEach(t=>t.enabled=true);setPhase('listening');}return;}
    c.busy=true;setPhase('thinking');
    // Prevent ambient audio from creating a second response while the agenda is being consulted.
    c.stream?.getAudioTracks().forEach(t=>t.enabled=false);
    setSlots([]);setWarning('');
    for(const call of calls){
      c.seen.add(call.callId);let result:unknown={error:'Question invalide.'};
      if(++c.lookups>VOICE_MAX_LOOKUPS){stop('Limite de recherches atteinte pour cette conversation.');return;}
      if(call.question){
        try{const a=await props.current.ask(call.question);if(!active(c))return;result=voiceResult(a,props.current.zone);setSlots(a.slots);setWarning(a.warnings.length?'Certaines disponibilités ne sont pas confirmées.':'');}
        catch{result={error:'Impossible de consulter les agendas. Ne confirme aucune disponibilité.'};if(active(c))setWarning('Agenda momentanément indisponible.');}
      }
      send(c,{type:'conversation.item.create',item:{type:'function_call_output',call_id:call.callId,output:JSON.stringify(result)}});
    }
    if(!active(c))return;
    c.busy=false;send(c,{type:'response.create'});
  }
  async function start(){
    if(connection.current)return;
    setError('');setSlots([]);setWarning('');setSeconds(VOICE_SECONDS);setPhase('connecting');
    let c:Connection|null=null;
    try{
      if(!navigator.mediaDevices?.getUserMedia||!window.RTCPeerConnection)throw new Error('Cet appareil ne prend pas en charge la conversation temps réel.');
      const pc=new RTCPeerConnection(),dc=pc.createDataChannel('oai-events');
      c={pc,dc,stream:null,callId:null,headers:null,timer:null,deadline:Date.now()+25000,lookups:0,seen:new Set(),busy:false};connection.current=c;
      const current=c;
      current.timer=setInterval(()=>{if(!active(current))return;const left=Math.max(0,Math.ceil((current.deadline-Date.now())/1000));if(current.callId)setSeconds(left);if(left<=0)stop(current.callId?'Durée maximale atteinte.':'La connexion audio a expiré.');},500);
      pc.ontrack=event=>{if(!active(current)||!audio.current)return;audio.current.srcObject=event.streams[0]||new MediaStream([event.track]);void audio.current.play().catch(()=>{if(active(current))stop('La lecture audio a été bloquée. Relance la conversation.');});};
      pc.onconnectionstatechange=()=>{if(active(current)&&['failed','closed'].includes(pc.connectionState))stop('Connexion audio interrompue.');};
      dc.onmessage=event=>{void handle(current,event.data).catch(()=>{if(active(current))stop('Conversation interrompue.');});};
      dc.onerror=()=>{if(active(current))stop('Connexion audio interrompue.');};
      dc.onclose=()=>{if(active(current))stop();};
      dc.onopen=()=>{if(active(current)){setPhase('thinking');current.stream?.getAudioTracks().forEach(t=>t.enabled=false);send(current,{type:'response.create',response:{instructions:'Salue brièvement et demande ce que tu peux vérifier dans son agenda. Ne fais pas de recherche avant sa question.'}});}};
      const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
      if(!active(current)){stream.getTracks().forEach(t=>t.stop());return;}
      current.stream=stream;stream.getTracks().forEach(t=>pc.addTrack(t,stream));
      const offer=await pc.createOffer();if(!active(current))return;await pc.setLocalDescription(offer);if(!active(current))return;
      current.headers=await getAuthHeaders();if(!active(current))return;
      const res=await fetch(endpoint,{method:'POST',headers:current.headers,body:JSON.stringify({action:'start',sdp:offer.sdp}),signal:AbortSignal.timeout(24000)});
      const result=await res.json();if(!res.ok)throw new Error(result.error||'Connexion vocale impossible.');
      current.callId=result.callId;
      if(!active(current)){hangup(current);return;}
      current.deadline=Date.now()+Math.min(Number(result.seconds)||VOICE_SECONDS,VOICE_SECONDS)*1000;
      await pc.setRemoteDescription({type:'answer',sdp:result.sdp});
    }catch(e){if(c&&!active(c))return;stop(e instanceof Error&&e.name==='NotAllowedError'?'Autorise le microphone pour parler à H+.':e instanceof Error?e.message:'Impossible de démarrer la conversation.');}
  }
  const running=phase!=='ready'&&phase!=='ended',status=phase==='connecting'?'Connexion…':phase==='listening'?'Je t’écoute…':phase==='thinking'?'Je consulte ton agenda…':phase==='speaking'?'Je te réponds…':phase==='ended'?'Conversation terminée':'On parle de ton agenda ?';
  return <div className={styles.voiceBackdrop} onClick={()=>{stop();onClose();}}><section ref={sheet} role="dialog" aria-modal="true" aria-label="Coach vocal Agenda" className={styles.voiceSheet} onClick={e=>e.stopPropagation()}>
    <header className={styles.voiceHeader}><div><strong>Mon assistant H+</strong><small>Agenda · conversation naturelle</small></div><button ref={closeRef} type="button" className={styles.close} onClick={()=>{stop();onClose();}} aria-label="Fermer">×</button></header>
    <div className={styles.orbZone}><button type="button" className={styles.orb} data-phase={phase} disabled={running} onClick={()=>void start()} aria-label="Démarrer la conversation"><span>{phase==='thinking'||phase==='connecting'?'···':'✦'}</span></button><strong role="status">{status}</strong><small>{running?phase==='connecting'?'Autorise le micro si nécessaire.':'Parle naturellement, sans toucher de bouton.':phase==='ready'?'Touche le cercle pour commencer.':'Touche le cercle pour recommencer.'}</small>{running&&<small>{Math.floor(seconds/60)}:{String(seconds%60).padStart(2,'0')}</small>}</div>
    <audio ref={audio} autoPlay playsInline/>
    {warning&&<p className={styles.voiceError} role="status">{warning}</p>}
    {slots.length>0&&<div className={styles.voiceAnswer}>{slots.map(s=><button type="button" className={styles.slot} key={s.start} disabled={!canPlan} onClick={()=>{stop();onPlan(s);}}>{dateLabel(s.start,zone)} · {clock(s.start,zone)}–{clock(s.end,zone)} <span>Planifier ↗</span></button>)}</div>}
    {error&&<p className={styles.voiceError} role="alert">{error}</p>}
    {running&&<div className={styles.voiceForm}><button type="button" onClick={()=>stop()}>Terminer la conversation</button></div>}
    {!running&&<button type="button" className={styles.voiceButton} onClick={()=>{stop();onFallback();}}>Mode de secours</button>}
    <p className={styles.voicePrivacy}>La voix et les informations utiles de ton agenda sont traitées par OpenAI pendant la conversation. Aucun rendez-vous n’est modifié sans validation. 3 min maximum par conversation.</p>
  </section></div>;
}
