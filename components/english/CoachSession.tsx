'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { eapi, EnglishClientError, formatDuration, useSpeech } from './client';
import { guidedAction, isNaturalKind, naturalStatus, type GuidedPhase } from '@/lib/english/interactionMode';
import VocabHelpPanel from './VocabHelpPanel';
import type { HelpItem } from '@/lib/english/vocabHelp';
import SessionReportView, { type ReportData } from './SessionReportView';
import { audioExtension, classifyCapture, describeSttError, pickRecorderMime } from '@/lib/english/audioFormat';
import { formatReport, initialModel, pushDiag, reduce, sanitizeEvent, STATE_LABELS, type ConvEffect, type ConvEvent, type ConvModel, type DiagEntry } from '@/lib/english/conversationMachine';

type Correction = {
  original: string;
  corrected: string;
  natural?: string | null;
  explanationFr?: string;
  severity?: 'blocking' | 'minor';
};

type Msg = { role: 'user' | 'assistant'; text: string; translationFr?: string; correction?: Correction | null };

type SessionData = {
  id: string;
  kind: string;
  title: string;
  objective: string;
  status: string;
  target_minutes: number;
  duration_sec: number;
  scenario_id: string | null;
  started_at?: string | null;
  transcript: Msg[];
  report?: ReportData | null;
};

export type StartParams = {
  sessionId?: string;
  kind?: string;
  scenarioId?: string;
  topic?: string;
  objective?: string;
  minutes?: number;
  fresh?: boolean;
  suggested?: boolean;
  modality?: string;
};

type Props = StartParams & {
  voice?: string;
  speed?: number;
  autoRealtime?: boolean;
};

const REALTIME_KINDS = ['conversation', 'scenario', 'daily_summary', 'assessment', 'final_assessment'];
const TEXT_ONLY_KINDS = ['writing'];

type Phase = 'idle' | 'listening' | 'thinking' | 'speaking';

type RtUsageResult = {
  model: string;
  source: string;
  breakdown: { responses: number; audioIn: number; audioOut: number; textIn: number; textOut: number; cachedIn: number; costUsd: number };
};
type CostInfo = { conversationUsd: number; reportUsd: number; totalUsd: number; settled: boolean; rt: RtUsageResult | null; connectedSec: number };

const usd = (v: number) => `${v.toFixed(4)} USD`;

function CostPanel({ info }: { info: CostInfo }) {
  const b = info.rt?.breakdown;
  return (
    <div className="mb-3 rounded-2xl border border-white/10 bg-white/5 p-3 text-xs space-y-1">
      <div className="font-semibold text-sm">Coûts de la session</div>
      <div>Connexion vocale : {Math.floor(info.connectedSec / 60)} min {info.connectedSec % 60} s{info.rt ? ` · ${info.rt.model}` : ''}</div>
      {b && (
        <>
          <div>Audio : {b.audioIn} tokens entrants · {b.audioOut} sortants</div>
          <div>Texte : {b.textIn} entrants · {b.textOut} sortants · {b.cachedIn} en cache (inclus dans les entrants)</div>
          <div>{b.responses} réponses · source : {info.rt?.source}</div>
        </>
      )}
      <div>Conversation : {usd(info.conversationUsd)}{info.settled ? '' : ' (réservation, non régularisée)'}</div>
      <div>Bilan : {usd(info.reportUsd)}</div>
      <div className="font-semibold">Total session : {usd(info.totalUsd)}</div>
    </div>
  );
}

export default function CoachSession(props: Props) {
  const router = useRouter();
  const [session, setSession] = useState<SessionData | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [phase, setPhase] = useState<Phase>('idle');
  const [error, setError] = useState<string | null>(null);
  const [showTranscript, setShowTranscript] = useState(true);
  const [showTranslation, setShowTranslation] = useState(false);
  const [slow, setSlow] = useState(false);
  const [speed, setSpeed] = useState(props.speed || 1);
  const [text, setText] = useState('');
  const [done, setDone] = useState(false);
  const [report, setReport] = useState<ReportData | null>(null);
  const [assessment, setAssessment] = useState<Record<string, unknown> | null>(null);
  const [comparison, setComparison] = useState<{ initial: Record<string, unknown>; final: Record<string, unknown> } | null>(null);
  const [ending, setEnding] = useState(false);
  const [reportFailed, setReportFailed] = useState(false);
  const [costInfo, setCostInfo] = useState<CostInfo | null>(null);
  const usagePromiseRef = useRef<Promise<RtUsageResult | null>>(Promise.resolve(null));
  const connectedSecRef = useRef(0);
  const [elapsed, setElapsed] = useState(0);
  const [realtime, setRealtime] = useState(false);
  const [realtimeLive, setRealtimeLive] = useState(false);
  const { speak, stop: stopSpeech, speaking } = useSpeech(speed);

  const startedRef = useRef(false);
  const t0Ref = useRef(Date.now());
  const speakingSecRef = useRef(0);
  const messagesRef = useRef<Msg[]>([]);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recStartRef = useRef(0);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const dcRef = useRef<RTCDataChannel | null>(null);
  const usagesRef = useRef<Record<string, unknown>[]>([]);
  const wrapUpRef = useRef(false);
  const wrapUpAtRef = useRef(0);
  const convRef = useRef<ConvModel>(initialModel(Date.now()));
  const [conv, setConv] = useState<ConvModel>(convRef.current);
  const diagRef = useRef<DiagEntry[]>([]);
  const diagStartRef = useRef(Date.now());
  const [diagTick, setDiagTick] = useState(0);
  const [showDiag, setShowDiag] = useState(false);
  const [isPreview, setIsPreview] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [micState, setMicState] = useState('inactif');
  const [copied, setCopied] = useState(false);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const autoFinishRef = useRef(false);
  const streamRef = useRef<MediaStream | null>(null);
  const rtStartRef = useRef(0);
  const genRef = useRef(0);
  const sessionIdRef = useRef<string | null>(null);
  const recStreamRef = useRef<MediaStream | null>(null);
  const appendQueueRef = useRef<Promise<unknown>>(Promise.resolve());
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const proposedRef = useRef<Map<string, string>>(new Map());
  const helpShownRef = useRef(false);
  const onProposed = useCallback((items: HelpItem[]) => items.forEach((i) => proposedRef.current.set(i.term, i.translation)), []);
  const onHelpVisible = useCallback((v: boolean) => {
    if (v) helpShownRef.current = true;
  }, []);

  const kind = session?.kind || props.kind || 'conversation';
  const textOnly = TEXT_ONLY_KINDS.includes(kind);

  useEffect(() => {
    // Mode diagnostic : réservé aux déploiements Preview (jamais sur le domaine de production).
    const host = window.location.hostname;
    setIsPreview(process.env.NEXT_PUBLIC_VERCEL_ENV === 'preview' || (host.endsWith('.vercel.app') && host !== 'control-center-fmy-v2.vercel.app'));
  }, []);

  useEffect(() => {
    messagesRef.current = messages;
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages]);

  useEffect(() => {
    const timer = setInterval(() => setElapsed(Math.round((Date.now() - t0Ref.current) / 1000)), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (speaking) setPhase('speaking');
    else setPhase((p) => (p === 'speaking' ? 'idle' : p));
  }, [speaking]);

  const say = useCallback(
    async (value: string) => {
      try {
        await speak(value, { slow });
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Lecture audio impossible');
      }
    },
    [speak, slow]
  );

  const doTurn = useCallback(
    async (userText?: string, sess?: SessionData) => {
      const s = sess || session;
      if (!s) return;
      setError(null);
      setPhase('thinking');
      if (userText) setMessages((prev) => [...prev, { role: 'user', text: userText }]);
      try {
        const { turn } = await eapi<{ turn: { reply: string; translationFr?: string; correction?: Correction | null; done?: boolean } }>('chat', {
          body: {
            sessionId: s.id,
            text: userText,
            elapsedSec: Math.round((Date.now() - t0Ref.current) / 1000) + s.duration_sec,
            speakingSec: 0,
          },
        });
        setMessages((prev) => [...prev, { role: 'assistant', text: turn.reply, translationFr: turn.translationFr, correction: turn.correction }]);
        if (turn.done) setDone(true);
        setPhase('idle');
        await say(turn.reply);
      } catch (e) {
        setPhase('idle');
        setError(e instanceof Error ? e.message : 'Erreur');
      }
    },
    [session, say]
  );

  // Démarrage / reprise de la session
  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    const gen = ++genRef.current;
    const stale = () => genRef.current !== gen;
    (async () => {
      try {
        const stored = typeof window !== 'undefined' ? window.localStorage.getItem('english-voice-mode-v2') : null;
        const wantsRealtime =
          (stored ? stored === 'realtime' : props.autoRealtime ?? REALTIME_KINDS.includes(props.kind || '')) &&
          typeof RTCPeerConnection !== 'undefined';
        diag('state', `mode : ${wantsRealtime ? 'temps réel' : 'standard'} (préférence mémorisée : ${stored ?? 'aucune'})`);
        const res = await eapi<{ session: SessionData; resumed: boolean }>('session', {
          body: { action: 'start', ...props, mode: wantsRealtime ? 'realtime' : 'turn' },
        });
        if (stale()) return;
        const s = res.session;
        setSession(s);
        sessionIdRef.current = s.id;
        diagStartRef.current = Date.now();
        diag('state', `demandé : minutes=${props.minutes ?? 'non précisé'}, nouvelle=${Boolean(props.fresh)}, url=${window.location.search}`);
        diag('state', `session ${s.id.slice(0, 8)} cible ${s.target_minutes} min, démarrée il y a ${s.started_at ? Math.round((Date.now() - new Date(s.started_at).getTime()) / 1000) : 0} s, ${res.resumed ? 'REPRISE' : 'nouvelle'}, ${(s.transcript || []).length} messages`);
        // Même référence que le serveur (started_at) : le chronomètre et la limite serveur restent cohérents.
        t0Ref.current = s.started_at ? new Date(s.started_at).getTime() : Date.now() - s.duration_sec * 1000;
        if (s.status === 'completed') {
          setReport(s.report || null);
          setMessages(s.transcript || []);
          return;
        }
        const previous = s.transcript || [];
        setMessages(previous);
        const rtAllowed = wantsRealtime && !TEXT_ONLY_KINDS.includes(s.kind);
        setRealtime(rtAllowed);
        if (rtAllowed) {
          await startRealtime(s);
        } else if (previous.length === 0) {
          await doTurn(undefined, s);
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Impossible de démarrer la session');
      }
    })();
    return () => {
      // Nettoyage ressources vocales : rien ne consomme quand la session n'est plus active.
      genRef.current += 1;
      startedRef.current = false;
      pcRef.current?.close();
      pcRef.current = null;
      releaseAudioElement();
      streamRef.current?.getTracks().forEach((t) => t.stop());
      if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
      recStreamRef.current?.getTracks().forEach((t) => t.stop());
      if (rtStartRef.current) {
        const seconds = Math.round((Date.now() - rtStartRef.current) / 1000);
        rtStartRef.current = 0;
        if (sessionIdRef.current) void eapi('session', { body: { action: 'realtime-usage', sessionId: sessionIdRef.current, durationSec: seconds, usages: usagesRef.current } }).catch(() => undefined);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ---------- Mode alternatif : enregistrement -> transcription -> IA -> synthèse ---------- */
  async function toggleMic() {
    if (!session) return;
    stopSpeech();
    if (recorderRef.current && recorderRef.current.state === 'recording') {
      recorderRef.current.stop();
      return;
    }
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
      recStreamRef.current = stream;
      const wanted = pickRecorderMime((m) => MediaRecorder.isTypeSupported(m));
      const rec = wanted ? new MediaRecorder(stream, { mimeType: wanted }) : new MediaRecorder(stream);
      const mime = rec.mimeType || wanted || 'audio/mp4';
      const chunks: Blob[] = [];
      // Niveau sonore maximal mesuré pendant la prise de parole : distingue silence réel et panne technique.
      let peak: number | null = null;
      let level: ReturnType<typeof setInterval> | undefined;
      try {
        const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new Ctx();
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 512;
        ctx.createMediaStreamSource(stream).connect(analyser);
        const data = new Uint8Array(analyser.fftSize);
        peak = 0;
        level = setInterval(() => {
          analyser.getByteTimeDomainData(data);
          let max = 0;
          for (const v of data) max = Math.max(max, Math.abs(v - 128) / 128);
          peak = Math.max(peak ?? 0, max);
        }, 100);
        rec.addEventListener('stop', () => {
          if (level) clearInterval(level);
          void ctx.close().catch(() => undefined);
        });
      } catch {
        peak = null;
      }
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      rec.onerror = () => diag('error', 'MediaRecorder : erreur pendant l\'enregistrement');
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const durationMs = Date.now() - recStartRef.current;
        speakingSecRef.current += durationMs / 1000;
        const blob = new Blob(chunks, { type: mime });
        diag('state', `enregistrement : ${mime}, ${blob.size} octets, ${durationMs} ms, niveau max ${peak === null ? 'n/d' : peak.toFixed(3)}`);
        const verdict = classifyCapture({ bytes: blob.size, durationMs, peakLevel: peak });
        if (verdict !== 'ok') {
          setPhase('idle');
          setError(
            verdict === 'silence'
              ? "Je n'ai rien entendu. Réessayez en parlant plus près du micro."
              : "Erreur technique : l'enregistrement du micro est vide (ce n'est pas un problème de voix). Réessayez, ou répondez par écrit."
          );
          return;
        }
        setPhase('thinking');
        try {
          const form = new FormData();
          form.append('audio', new File([blob], `speech.${audioExtension(mime)}`, { type: mime.split(';')[0] }));
          const last = messagesRef.current.filter((m) => m.role === 'assistant').slice(-1)[0];
          if (last) form.append('prompt', last.text.slice(0, 200));
          const { text: heard } = await eapi<{ text: string }>('stt', { form });
          if (!heard) {
            setPhase('idle');
            setError("La transcription n'a renvoyé aucun texte. Réessayez en parlant un peu plus longtemps, ou écrivez votre réponse.");
            return;
          }
          await doTurn(heard);
        } catch (e) {
          setPhase('idle');
          const info = describeSttError(e instanceof Error ? e.message : 'inconnue', (e as { status?: number })?.status);
          setError(info.text);
        }
      };
      recorderRef.current = rec;
      recStartRef.current = Date.now();
      rec.start(1000);
      setPhase('listening');
    } catch (e) {
      setPhase('idle');
      const denied = e instanceof DOMException && (e.name === 'NotAllowedError' || e.name === 'SecurityError');
      setError(
        denied
          ? "Accès au micro refusé. Autorisez le micro dans les réglages du navigateur, ou répondez par écrit ci-dessous."
          : 'Micro indisponible. Vous pouvez répondre par écrit.'
      );
    }
  }

  /* ---------- Temps réel (WebRTC, jeton éphémère) ---------- */
  async function startRealtime(s: SessionData) {
    const gen = genRef.current;
    const stale = () => genRef.current !== gen;
    let tokenIssued = false;
    try {
      convRef.current = initialModel(Date.now());
      setConv(convRef.current);
      diag('state', 'connecting : demande du jeton temps réel');
      const token = await eapi<{ value: string }>('session', { body: { action: 'realtime-token', sessionId: s.id } });
      tokenIssued = true;
      diag('state', 'jeton reçu (réservation budgétaire créée)');
      if (stale()) return;
      const pc = new RTCPeerConnection();
      pcRef.current = pc;
      releaseAudioElement();
      const audioEl = new Audio();
      audioElRef.current = audioEl;
      audioEl.autoplay = true;
      audioEl.setAttribute('playsinline', '');
      pc.ontrack = (e) => {
        audioEl.srcObject = e.streams[0];
        audioEl.play().catch((err) => diag('error', `lecture audio distante: ${err instanceof Error ? err.name : err}`));
      };
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      if (stale()) {
        stream.getTracks().forEach((t) => t.stop());
        pc.close();
        if (pcRef.current === pc) pcRef.current = null;
        return;
      }
      streamRef.current = stream;
      stream.getTracks().forEach((t) => pc.addTrack(t, stream));
      watchMicrophone(stream);

      const dc = pc.createDataChannel('oai-events');
      dc.onopen = () => {
        dcRef.current = dc;
        setRealtimeLive(true);
        diag('state', 'canal de données ouvert');
        dispatch({ type: 'connected', now: Date.now() });
      };
      dc.onclose = () => {
        if (dcRef.current === dc && convRef.current.state !== 'closing') dispatch({ type: 'connection_lost', now: Date.now(), reason: 'canal fermé' });
      };
      // Détection de parole, tours de parole et réponses : gérés nativement par OpenAI (semantic_vad). Le client ne fait que suivre l'état.
      dc.onmessage = (event) => {
        let ev: Record<string, unknown> & { type?: string; transcript?: string; response?: { status?: string; status_details?: { reason?: string; type?: string }; usage?: Record<string, unknown> }; error?: { code?: string } };
        try {
          ev = JSON.parse(event.data);
        } catch {
          return;
        }
        const now = Date.now();
        if (ev.type && !ev.type.endsWith('.delta')) diag(ev.type === 'error' ? 'error' : 'in', sanitizeEvent(ev));
        switch (ev.type) {
          case 'conversation.item.input_audio_transcription.completed': {
            const heard = String(ev.transcript || '').trim();
            if (heard) pushRealtimeMessage(s.id, 'user', heard);
            dispatch({ type: 'transcript', now });
            break;
          }
          case 'response.output_audio_transcript.done':
            if (ev.transcript?.trim()) pushRealtimeMessage(s.id, 'assistant', ev.transcript.trim());
            break;
          case 'response.created':
            dispatch({ type: 'response_created', now });
            break;
          case 'response.done':
            if (ev.response?.usage) usagesRef.current.push(ev.response.usage);
            {
              const status = ev.response?.status;
              const reason = ev.response?.status_details?.reason || ev.response?.status_details?.type;
              if (status === 'incomplete') diag('error', `réponse INCOMPLÈTE (génération interrompue : ${reason || 'motif inconnu'})${reason === 'max_output_tokens' ? ' — limite de génération atteinte' : ''}`);
              else if (status === 'cancelled') diag('state', `réponse annulée (${reason || 'interruption volontaire ou automatique'})`);
              else if (status === 'failed') diag('error', `réponse en échec (${reason || 'erreur technique'})`);
              else diag('state', 'génération terminée intégralement (lecture audio en cours ou terminée)');
              dispatch({ type: 'response_done', now, status, reason });
            }
            break;
          case 'output_audio_buffer.started':
            dispatch({ type: 'audio_started', now });
            break;
          case 'output_audio_buffer.stopped':
          case 'output_audio_buffer.cleared':
            diag('state', ev.type === 'output_audio_buffer.cleared' ? 'lecture audio interrompue (vidage du tampon)' : 'lecture audio terminée');
            dispatch({ type: 'audio_stopped', now });
            break;
          case 'input_audio_buffer.speech_started':
            if (convRef.current.state === 'coach_speaking') diag('error', 'parole détectée PENDANT que le coach parle (écho ou interruption)');
            dispatch({ type: 'speech_started', now });
            break;
          case 'input_audio_buffer.speech_stopped':
            dispatch({ type: 'speech_stopped', now });
            break;
        }
      };
      pc.onconnectionstatechange = () => {
        diag('state', `webrtc ${pc.connectionState}`);
        if (pc.connectionState === 'failed') dispatch({ type: 'connection_lost', now: Date.now(), reason: 'webrtc failed' });
      };

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      const answer = await fetch('https://api.openai.com/v1/realtime/calls', {
        method: 'POST',
        body: offer.sdp,
        headers: { Authorization: `Bearer ${token.value}`, 'Content-Type': 'application/sdp' },
      });
      if (!answer.ok) throw new Error('Handshake temps réel refusé');
      const answerSdp = await answer.text();
      if (stale()) {
        pc.close();
        streamRef.current?.getTracks().forEach((t) => t.stop());
        return;
      }
      await pc.setRemoteDescription({ type: 'answer', sdp: answerSdp });
      rtStartRef.current = Date.now();
    } catch (e) {
      if (stale()) return;
      diag('error', `démarrage temps réel échoué : ${e instanceof Error ? `${e.name}: ${e.message}` : String(e)}`);
      pcRef.current?.close();
      pcRef.current = null;
      releaseAudioElement();
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      dispatch({ type: 'connection_lost', now: Date.now(), reason: 'démarrage refusé' });
      // Échec après l'émission du jeton : on libère la réservation budgétaire (aucune connexion, aucune consommation).
      if (tokenIssued && !rtStartRef.current) void eapi('session', { body: { action: 'realtime-usage', sessionId: s.id, durationSec: 0, usages: [] } }).catch(() => undefined);
      const denied = e instanceof DOMException && e.name === 'NotAllowedError';
      await fallbackToTurn(
        denied
          ? 'Accès au micro refusé : passage en mode écrit/enregistrement.'
          : `Temps réel indisponible (${e instanceof Error ? e.message : 'erreur'}). Mode standard activé.`,
        s
      );
    }
  }

  function diag(kind: DiagEntry['kind'], text: string) {
    diagRef.current = pushDiag(diagRef.current, { t: Date.now() - diagStartRef.current, kind, text });
  }

  function sendRt(payload: Record<string, unknown>) {
    const dc = dcRef.current;
    if (!dc || dc.readyState !== 'open') {
      diag('error', `envoi impossible (${String(payload.type)}) : canal fermé`);
      return;
    }
    try {
      dc.send(JSON.stringify(payload));
      diag('out', sanitizeEvent(payload));
    } catch (e) {
      diag('error', `envoi échoué (${String(payload.type)}): ${e instanceof Error ? e.message : e}`);
    }
  }

  function runEffect(effect: ConvEffect) {
    diag('effect', effect.type);
    if (effect.type === 'send_response_create') sendRt({ type: 'response.create' });
    else if (effect.type === 'finish_truncated_reply')
      sendRt({
        type: 'response.create',
        response: { instructions: 'Your previous reply was cut off. In ONE short sentence (max 20 words), finish your last thought or repeat your question, then stop and wait for the learner. Do not apologise.' },
      });
    else if (effect.type === 'commit_audio') {
      sendRt({ type: 'input_audio_buffer.commit' });
      sendRt({ type: 'response.create' });
    } else setError(effect.message);
  }

  function dispatch(ev: ConvEvent) {
    const before = convRef.current.state;
    const { model, effects } = reduce(convRef.current, ev);
    convRef.current = model;
    setConv(model);
    if (model.state !== before) diag('state', `${before} → ${model.state}${ev.type === 'connection_lost' && ev.reason ? ` (${ev.reason})` : ''}`);
    effects.forEach(runEffect);
  }

  // Niveau sonore réellement capté par le micro (indicateur visuel + journal).
  function watchMicrophone(stream: MediaStream) {
    const track = stream.getAudioTracks()[0];
    if (track) {
      track.onmute = () => {
        setMicState('coupé par le système');
        diag('mic', 'muted');
      };
      track.onunmute = () => {
        setMicState('actif');
        diag('mic', 'unmuted');
      };
      track.onended = () => {
        setMicState('inactif');
        diag('mic', 'ended');
      };
      setMicState(track.readyState === 'live' && !track.muted ? 'actif' : 'inactif');
      diag('mic', `piste ${track.readyState}, muted=${track.muted}`);
    }
    try {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      void ctx.resume().catch(() => undefined);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      ctx.createMediaStreamSource(stream).connect(analyser);
      audioCtxRef.current = ctx;
      analyserRef.current = analyser;
    } catch (e) {
      diag('error', `niveau micro indisponible: ${e instanceof Error ? e.message : e}`);
    }
  }

  async function copyReport() {
    const meta = {
      navigateur: navigator.userAgent,
      session: session?.id || '',
      modele_temps_reel: kind === 'scenario' ? 'gpt-realtime-2.1' : 'gpt-realtime-2.1-mini (selon type)',
      etat: convRef.current.state,
      duree_connexion_s: rtStartRef.current ? Math.round((Date.now() - rtStartRef.current) / 1000) : 0,
      reponses_facturees: usagesRef.current.length,
      version: process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA?.slice(0, 7) || 'inconnue',
    };
    const report = formatReport(diagRef.current, meta);
    try {
      await navigator.clipboard.writeText(report);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      window.prompt('Copiez le rapport :', report);
    }
  }

  function pushRealtimeMessage(sessionId: string, role: 'user' | 'assistant', value: string) {
    setMessages((prev) => [...prev, { role, text: value }]);
    if (role === 'user') speakingSecRef.current += Math.min(value.split(/\s+/).length / 2.5, 30);
    const body = { action: 'append', sessionId, messages: [{ role, text: value }], durationSec: Math.round((Date.now() - t0Ref.current) / 1000) };
    appendQueueRef.current = appendQueueRef.current.then(() => eapi('session', { body }).catch(() => undefined));
  }

  // Fermeture immédiate et synchrone du micro, du canal et de la connexion ; l'envoi de la consommation se fait ensuite sans bloquer le bilan.
  function interruptCoach() {
    sendRt({ type: 'response.cancel' });
    sendRt({ type: 'output_audio_buffer.clear' });
  }

  // Un élément audio resté attaché à un flux mort peut garder la session audio iOS et dégrader les conversations suivantes.
  function releaseAudioElement() {
    const el = audioElRef.current;
    audioElRef.current = null;
    if (!el) return;
    try {
      el.pause();
      el.srcObject = null;
      el.removeAttribute('src');
    } catch {
      /* déjà libéré */
    }
  }

  function closeRealtime() {
    const pc = pcRef.current;
    if (!pc) return;
    try {
      dcRef.current?.close();
    } catch {
      /* déjà fermé */
    }
    dcRef.current = null;
    analyserRef.current = null;
    void audioCtxRef.current?.close().catch(() => undefined);
    audioCtxRef.current = null;
    setMicLevel(0);
    setMicState('inactif');
    pc.getSenders().forEach((sender) => sender.track?.stop());
    pc.close();
    pcRef.current = null;
    releaseAudioElement();
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setRealtimeLive(false);
    setPhase('idle');
    diag('state', 'connexion, micro et flux audio fermés');
    const seconds = rtStartRef.current ? (Date.now() - rtStartRef.current) / 1000 : 0;
    const usages = usagesRef.current;
    usagesRef.current = [];
    rtStartRef.current = 0;
    if (session && seconds > 0) {
      connectedSecRef.current += Math.round(seconds);
      usagePromiseRef.current = eapi<RtUsageResult>('session', { body: { action: 'realtime-usage', sessionId: session.id, durationSec: Math.round(seconds), usages } }).catch(() => null);
    }
  }

  async function fallbackToTurn(message: string, s?: SessionData) {
    closeRealtime();
    setRealtime(false);
    setError(message);
    // Repli ponctuel : on ne mémorise pas le mode standard, pour que la prochaine session retente le temps réel.
    const target = s || session;
    if (target && messagesRef.current.length === 0) {
      await doTurn(undefined, target);
      // Lancée sans geste de l'utilisateur, la lecture automatique peut être bloquée par iOS.
      setError(`${message} Si vous n'entendez rien, touchez 🔁 pour écouter la question.`);
    }
  }

  // Fin de temps : à l'échéance le coach conclut en une phrase, puis à +30 s la voix est coupée et le bilan se lance seul.
  // Les échéances se vérifient sur l'horloge réelle (pas sur le compteur d'affichage) et à chaque retour au premier plan.
  const deadlinesRef = useRef<() => void>(() => undefined);
  deadlinesRef.current = () => {
    if (!session || !realtimeLive) return;
    const target = session.target_minutes * 60;
    const sinceStart = (Date.now() - t0Ref.current) / 1000;
    const connected = rtStartRef.current ? (Date.now() - rtStartRef.current) / 1000 : 0;
    if (sinceStart >= target && !wrapUpRef.current) {
      wrapUpRef.current = true;
      wrapUpAtRef.current = Date.now();
      diag('effect', `fin de temps (${Math.round(sinceStart)} s) : phrase de clôture demandée`);
      if (convRef.current.responseActive) sendRt({ type: 'response.cancel' });
      sendRt({
        type: 'response.create',
        response: { instructions: 'Time is up. Say one short closing sentence (max 15 words), thank the learner, and do not ask any question.' },
      });
    }
    // Arrêt dès que la phrase de clôture est terminée, au plus tard 30 s après l'échéance.
    const closingDone = wrapUpRef.current && Date.now() - wrapUpAtRef.current > 4000 && !convRef.current.responseActive && convRef.current.state !== 'coach_speaking';
    if ((closingDone || sinceStart >= target + 30 || connected >= target + 60) && !autoFinishRef.current) {
      autoFinishRef.current = true;
      diag('effect', `arrêt automatique (${Math.round(sinceStart)} s)`);
      void finish(false);
    }
  };

  useEffect(() => {
    if (!realtimeLive) return;
    const check = () => {
      dispatch({ type: 'tick', now: Date.now() });
      deadlinesRef.current();
    };
    const timer = setInterval(check, 1000);
    const buffer = new Uint8Array(512);
    const meter = setInterval(() => {
      const analyser = analyserRef.current;
      if (!analyser) return;
      analyser.getByteTimeDomainData(buffer);
      let sum = 0;
      for (const v of buffer) sum += ((v - 128) / 128) ** 2;
      setMicLevel(Math.min(1, Math.sqrt(sum / buffer.length) * 4));
    }, 120);
    const diagTimer = setInterval(() => setDiagTick((n) => n + 1), 1000);
    document.addEventListener('visibilitychange', check);
    window.addEventListener('pageshow', check);
    return () => {
      clearInterval(timer);
      clearInterval(meter);
      clearInterval(diagTimer);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('pageshow', check);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [realtimeLive]);

  // Reprise manuelle après une coupure : une seule nouvelle connexion, uniquement sur action de l'utilisateur.
  async function reconnect() {
    if (!session) return;
    setError(null);
    closeRealtime();
    autoFinishRef.current = false;
    await startRealtime(session);
  }

  async function switchMode() {
    if (!session) return;
    if (realtime) {
      window.localStorage.setItem('english-voice-mode-v2', 'turn');
      closeRealtime();
      setRealtime(false);
    } else {
      window.localStorage.setItem('english-voice-mode-v2', 'realtime');
      setRealtime(true);
      await startRealtime(session);
    }
  }

  /* ---------- Fin de session ---------- */
  async function finish(abandon = false) {
    if (!session) return;
    setEnding(true);
    setReportFailed(false);
    setError(null);
    stopSpeech();
    if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
    dispatch({ type: 'finish', now: Date.now() });
    closeRealtime();
    await appendQueueRef.current;
    try {
      const res = await eapi<{ report: ReportData; assessment?: Record<string, unknown> | null; comparison?: { initial: Record<string, unknown>; final: Record<string, unknown> } | null }>('session', {
        body: {
          action: 'end',
          sessionId: session.id,
          durationSec: Math.round((Date.now() - t0Ref.current) / 1000),
          speakingSec: Math.round(speakingSecRef.current),
          abandon,
          vocabHelp: { shown: helpShownRef.current, proposed: [...proposedRef.current].map(([term, translation]) => ({ term, translation })) },
        },
      });
      setReport(res.report);
      void loadCost(session.id);
      setAssessment(res.assessment || null);
      setComparison(res.comparison || null);
    } catch (e) {
      setError((e instanceof Error ? e.message : 'Bilan impossible') + ' Vos échanges sont sauvegardés : relancez le bilan.');
      setReportFailed(true);
      autoFinishRef.current = false;
    } finally {
      setEnding(false);
    }
  }

  async function loadCost(sessionId: string) {
    const rt = await usagePromiseRef.current;
    const db = await eapi<{ conversationUsd: number; reportUsd: number; totalUsd: number; settled: boolean }>('session', { body: { action: 'cost', sessionId } }).catch(() => null);
    if (db) setCostInfo({ ...db, rt, connectedSec: connectedSecRef.current });
  }

  async function sendText() {
    const value = text.trim();
    if (!value || !session) return;
    setText('');
    stopSpeech();
    speakingSecRef.current += Math.min(value.split(/\s+/).length / 2.5, 30);
    await doTurn(value);
  }

  const lastCoach = [...messages].reverse().find((m) => m.role === 'assistant');

  if (report) {
    return (
      <>
      {costInfo && <CostPanel info={costInfo} />}
      <SessionReportView
        report={report}
        assessment={assessment}
        comparison={comparison}
        title={session?.title || ''}
        onClose={() => router.push('/dashboard/english')}
        speak={(t, o) => speak(t, o)}
      />
      </>
    );
  }

  const remaining = session ? Math.max(session.target_minutes * 60 - elapsed, 0) : 0;
  const live = realtime && (realtimeLive || conv.state === 'error');
  // Mode réellement utilisé : naturel uniquement si la connexion temps réel est (ou doit être) active.
  const effectiveMode: 'natural' | 'guided' = realtime || (!session && isNaturalKind(props.kind) && !textOnly) ? 'natural' : 'guided';
  const naturalInfo = naturalStatus(conv.state);
  const toneClass = { coach: 'bg-sky-400', you: 'bg-emerald-400', think: 'bg-amber-400', wait: 'bg-white/40', off: 'bg-rose-500' }[naturalInfo.tone];
  const phaseLabel = live
    ? STATE_LABELS[conv.state]
    : phase === 'listening' ? "Je t'écoute…" : phase === 'thinking' ? 'Réflexion…' : phase === 'speaking' ? 'Le coach parle…' : 'À toi de parler';

  // Teinte de l'ambiance visuelle : reflet purement graphique de l'état existant du coach.
  const voiceTone = live
    ? ({ coach_speaking: 'coach', user_speaking: 'speak', waiting_user: 'you', analyzing: 'think', closing: 'close', error: 'error', connecting: 'wait' } as const)[conv.state]
    : ({ listening: 'speak', thinking: 'think', speaking: 'coach', idle: 'you' } as const)[phase];

  return (
    <div data-tone={voiceTone} className="ec-voice flex flex-col h-[calc(100dvh-6.5rem)] min-h-[480px]">
      <div className="flex items-start justify-between gap-3 pb-2">
        <div className="min-w-0">
          <div className={`ec-timer shrink-0 font-semibold tabular-nums ${remaining <= 30 ? 'text-rose-300' : 'text-white'}`} aria-label="Temps restant">
            {formatDuration(remaining)}
          </div>
          <div className="mt-1 text-sm font-medium truncate">{session?.title || 'Chargement…'}</div>
          <div className="text-xs text-white/50">
            {formatDuration(elapsed)} écoulé{realtime && realtimeLive ? ' · temps réel' : ''}
          </div>
        </div>
        <button onClick={() => finish(false)} disabled={ending || !session} className="shrink-0 rounded-2xl border border-rose-400/30 bg-rose-500/15 text-rose-200 px-4 py-2.5 text-sm font-semibold disabled:opacity-40">
          {ending ? 'Bilan…' : reportFailed ? 'Relancer le bilan' : 'Terminer'}
        </button>
      </div>

      {effectiveMode === 'natural' ? (
        <div className="mb-1.5 flex items-center gap-2 rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-2.5 py-1.5 text-xs text-emerald-100">
          <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${toneClass} ${naturalInfo.tone === 'off' || naturalInfo.tone === 'wait' ? '' : 'animate-pulse'}`} />
          <span className="font-semibold">{naturalInfo.label}</span>
          <span className="min-w-0 truncate text-emerald-200/80">🗣️ Conversation naturelle · Mains libres</span>
        </div>
      ) : (
        <div className="mb-1.5 rounded-xl border border-sky-400/30 bg-sky-500/10 px-2.5 py-1.5 text-xs text-sky-100">
          <span className="mr-1 font-semibold">🎯 Exercice guidé ·</span>
          {guidedAction(phase as GuidedPhase, textOnly)}
        </div>
      )}
      {!textOnly && kind !== 'listening' && kind !== 'pronunciation' && (
        <VocabHelpPanel
          question={([...messages].reverse().find((m) => m.role === 'assistant' && m.text.includes('?')) ?? null)?.text ?? null}
          canPlay={!realtime || conv.state === 'waiting_user'}
          speak={(t) => speak(t, {})}
          onVisibleChange={onHelpVisible}
          onProposed={onProposed}
        />
      )}
      <div ref={scrollRef} className="ec-transcript min-h-[30dvh] flex-1 overflow-y-auto space-y-2 rounded-2xl border border-white/10 bg-white/5 p-2">
        {!showTranscript && messages.length > 0 && (
          <div className="text-center text-sm text-white/40 py-8">Transcription masquée — concentrez-vous sur l&apos;écoute.</div>
        )}
        {showTranscript &&
          messages.map((m, i) => (
            <div key={i} className={m.role === 'user' ? 'flex justify-end' : 'flex justify-start'}>
              <div className={`ec-bubble max-w-[94%] break-words rounded-2xl px-3 py-2 text-[17px] leading-relaxed ${m.role === 'user' ? 'bg-indigo-600 text-white' : 'bg-white/10 text-white'}`}>
                <div>{m.text}</div>
                {showTranslation && m.translationFr && <div className="mt-1.5 border-t border-white/10 pt-1.5 text-[15px] leading-snug text-white/70 italic">{m.translationFr}</div>}
                {m.correction && (
                  <div className="mt-2 rounded-xl bg-amber-500/15 border border-amber-400/30 p-2 text-xs space-y-1">
                    <div className="text-white/60 line-through">{m.correction.original}</div>
                    <div className="text-emerald-300 font-medium">{m.correction.corrected}</div>
                    {m.correction.natural && <div className="text-sky-300">Plus naturel : {m.correction.natural}</div>}
                    {m.correction.explanationFr && <div className="text-white/80">{m.correction.explanationFr}</div>}
                    <div className="flex gap-2 pt-1">
                      <button onClick={() => say(m.correction!.corrected)} className="rounded-lg bg-white/10 px-2 py-1">🔊 Écouter</button>
                      <button onClick={toggleMic} className="rounded-lg bg-white/10 px-2 py-1">🎤 Répéter</button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          ))}
        {phase === 'thinking' && <div className="text-xs text-white/50 animate-pulse">Le coach réfléchit…</div>}
      </div>

      {isPreview && showDiag && (
        <div className="mt-2 rounded-xl border border-amber-400/30 bg-black/60 p-2 text-[10px] font-mono" data-tick={diagTick}>
          <div className="flex items-center justify-between pb-1 text-xs">
            <span>Diagnostic (Preview) · état : {conv.state} · réponse active : {String(conv.responseActive)}</span>
            <button onClick={copyReport} className="rounded-lg bg-white/15 px-2 py-1">{copied ? 'Copié ✓' : 'Copier le rapport'}</button>
          </div>
          <div className="max-h-48 overflow-y-auto space-y-0.5">
            {diagRef.current.slice(-80).map((e, i) => (
              <div key={i} className={e.kind === 'error' ? 'text-rose-300' : e.kind === 'state' ? 'text-emerald-300' : e.kind === 'out' ? 'text-sky-300' : 'text-white/70'}>
                {(e.t / 1000).toFixed(1)}s [{e.kind}] {e.text}
              </div>
            ))}
          </div>
        </div>
      )}
      {error && <div className="mt-2 rounded-xl bg-rose-500/15 border border-rose-400/30 px-3 py-2 text-xs text-rose-100">{error}</div>}
      {done && <div className="mt-2 rounded-xl bg-emerald-500/15 border border-emerald-400/30 px-3 py-2 text-xs text-emerald-100">Objectif atteint : terminez la session pour obtenir votre bilan.</div>}

      <div className="pt-2 space-y-2">
        {(textOnly || !realtime || error) && (
          <div className="flex gap-2">
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && sendText()}
              placeholder={textOnly ? 'Écrivez votre réponse en anglais…' : 'Ou répondez par écrit…'}
              className="flex-1 rounded-xl bg-white/10 border border-white/10 px-3 py-2 text-sm outline-none focus:border-indigo-400"
            />
            <button onClick={sendText} disabled={!text.trim() || phase === 'thinking'} className="rounded-xl bg-indigo-600 px-4 text-sm font-medium disabled:opacity-40">Envoyer</button>
          </div>
        )}

        <div className="text-center text-base font-semibold tracking-tight text-white" aria-live="polite">{phaseLabel}</div>
        {realtime && realtimeLive && (
          <div className="space-y-1">
            <div className="mx-auto h-2 w-48 overflow-hidden rounded-full bg-white/10" aria-label="Niveau du micro">
              <div className="h-full rounded-full bg-emerald-400 transition-[width] duration-100" style={{ width: `${Math.round(micLevel * 100)}%` }} />
            </div>
            <div className="text-center text-[11px] text-white/50">
              Micro : {micState} · Connexion : {conv.state === 'error' ? 'interrompue' : 'active'}
            </div>
          </div>
        )}
        {realtime && conv.state === 'error' && (
          <div className="text-center">
            <button onClick={reconnect} className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-medium">Reprendre la conversation</button>
            <div className="mt-1 text-[11px] text-white/50">Rouvre une connexion vocale ; le coach ne se souvient pas des échanges précédents (ils restent dans le bilan).</div>
          </div>
        )}
        <div className="flex items-center justify-center gap-6">
          <button onClick={() => lastCoach && say(lastCoach.text)} disabled={!lastCoach} className="ec-roundbtn h-12 w-12 rounded-full bg-white/10 text-lg disabled:opacity-30" aria-label="Réécouter">🔁</button>
          {!realtime && !textOnly && (
            <button
              onClick={toggleMic}
              disabled={!session || phase === 'thinking'}
              aria-label="Microphone"
              className={`ec-mainbtn h-[72px] w-[72px] rounded-full text-3xl shadow-lg transition ${phase === 'listening' ? 'bg-rose-500 animate-pulse' : 'bg-indigo-600 hover:bg-indigo-500'} disabled:opacity-40`}
            >
              🎤
            </button>
          )}
          {realtime && (
            <div
              className={`ec-orb h-[72px] w-[72px] rounded-full flex items-center justify-center text-3xl ${
                conv.state === 'coach_speaking' || conv.state === 'user_speaking' || conv.state === 'analyzing' ? 'ec-orb-active' : conv.state === 'error' ? '' : 'ec-orb-idle'
              }`}
            >
              {conv.state === 'coach_speaking' ? '🔊' : conv.state === 'analyzing' ? '💭' : '🎙️'}
            </div>
          )}
          <button
            onClick={() => {
              setSlow(true);
              if (lastCoach) void speak(lastCoach.text, { slow: true });
            }}
            disabled={!lastCoach}
            className="ec-roundbtn h-12 w-12 rounded-full bg-white/10 text-lg disabled:opacity-30"
            aria-label="Parler plus lentement"
          >
            🐢
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-2 text-xs">
          <Chip active={showTranscript} onClick={() => setShowTranscript((v) => !v)}>Transcription</Chip>
          <Chip active={showTranslation} onClick={() => setShowTranslation((v) => !v)}>Traduction</Chip>
          <Chip onClick={() => doTurn('Please explain that in French, briefly.')} disabled={realtime || phase === 'thinking'}>Explique-moi</Chip>
          {phase === 'speaking' && !realtime && <Chip onClick={stopSpeech}>Interrompre</Chip>}
          {realtime && realtimeLive && conv.state === 'coach_speaking' && <Chip onClick={interruptCoach}>Interrompre</Chip>}
          {isPreview && <Chip active={showDiag} onClick={() => setShowDiag((v) => !v)}>Diagnostic</Chip>}
          {!textOnly && <Chip onClick={switchMode}>{realtime ? 'Passer en mode standard' : 'Temps réel'}</Chip>}
          <label className="flex items-center gap-1 text-white/60">
            Vitesse
            <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))} className="bg-white/10 rounded-lg px-1 py-1">
              {[0.7, 0.85, 1, 1.15].map((v) => (
                <option key={v} value={v}>{v}×</option>
              ))}
            </select>
          </label>
        </div>
      </div>
    </div>
  );
}

function Chip({ children, onClick, active, disabled }: { children: React.ReactNode; onClick: () => void; active?: boolean; disabled?: boolean }) {
  return (
    <button onClick={onClick} disabled={disabled} className={`rounded-full px-3 py-1.5 border disabled:opacity-30 ${active ? 'bg-indigo-600/40 border-indigo-400/50' : 'bg-white/5 border-white/10'}`}>
      {children}
    </button>
  );
}

export { EnglishClientError };
