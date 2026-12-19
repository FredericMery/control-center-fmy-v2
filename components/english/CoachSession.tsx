'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { eapi, EnglishClientError, formatDuration, useSpeech } from './client';
import SessionReportView, { type ReportData } from './SessionReportView';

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
};

type Props = StartParams & {
  voice?: string;
  speed?: number;
  autoRealtime?: boolean;
};

const REALTIME_KINDS = ['conversation', 'scenario', 'daily_summary'];
const TEXT_ONLY_KINDS = ['writing'];

type Phase = 'idle' | 'listening' | 'thinking' | 'speaking';

const normalizeWords = (t: string) => t.toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').split(/\s+/).filter(Boolean);

// Écarte les transcriptions vides, très courtes, ou qui reprennent (presque) mot pour mot une phrase récente du coach.
function isEchoOrNoise(heard: string, history: { role: string; text: string }[]): boolean {
  const words = normalizeWords(heard);
  if (words.length < 2 && !/^(yes|no|ok|okay|sure|hello|hi|thanks|bye)$/.test(words[0] || '')) return true;
  const recentCoach = history.filter((m) => m.role === 'assistant').slice(-2);
  return recentCoach.some((m) => {
    const coachWords = new Set(normalizeWords(m.text));
    if (!coachWords.size) return false;
    const shared = words.filter((w) => coachWords.has(w)).length;
    return words.length >= 3 && shared / words.length >= 0.75;
  });
}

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
  const dcRef = useRef<RTCDataChannel | null>(null);
  const usagesRef = useRef<Record<string, unknown>[]>([]);
  const wrapUpRef = useRef(false);
  const responseActiveRef = useRef(false);
  const lastResponseAtRef = useRef(0);
  const unmuteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [bargeIn, setBargeIn] = useState(false);
  const bargeInRef = useRef(false);
  const autoFinishRef = useRef(false);
  const streamRef = useRef<MediaStream | null>(null);
  const rtStartRef = useRef(0);
  const genRef = useRef(0);
  const sessionIdRef = useRef<string | null>(null);
  const recStreamRef = useRef<MediaStream | null>(null);
  const appendQueueRef = useRef<Promise<unknown>>(Promise.resolve());
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const kind = session?.kind || props.kind || 'conversation';
  const textOnly = TEXT_ONLY_KINDS.includes(kind);

  useEffect(() => {
    const stored = window.localStorage.getItem('english-barge-in') === '1';
    bargeInRef.current = stored;
    setBargeIn(stored);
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
        const stored = typeof window !== 'undefined' ? window.localStorage.getItem('english-voice-mode') : null;
        const wantsRealtime =
          (stored ? stored === 'realtime' : props.autoRealtime ?? REALTIME_KINDS.includes(props.kind || '')) &&
          typeof RTCPeerConnection !== 'undefined';
        const res = await eapi<{ session: SessionData; resumed: boolean }>('session', {
          body: { action: 'start', ...props, mode: wantsRealtime ? 'realtime' : 'turn' },
        });
        if (stale()) return;
        const s = res.session;
        setSession(s);
        sessionIdRef.current = s.id;
        t0Ref.current = Date.now() - s.duration_sec * 1000;
        if (s.status === 'completed') {
          setReport(s.report || null);
          setMessages(s.transcript || []);
          return;
        }
        const previous = s.transcript || [];
        setMessages(previous);
        const rtAllowed = wantsRealtime && !TEXT_ONLY_KINDS.includes(s.kind) && s.kind !== 'assessment';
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
      const mime = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/mp4';
      const rec = new MediaRecorder(stream, { mimeType: mime });
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        speakingSecRef.current += (Date.now() - recStartRef.current) / 1000;
        const blob = new Blob(chunks, { type: mime });
        if (blob.size < 1500) {
          setPhase('idle');
          setError("Je n'ai rien entendu. Réessayez en parlant plus près du micro.");
          return;
        }
        setPhase('thinking');
        try {
          const form = new FormData();
          form.append('audio', new File([blob], mime === 'audio/webm' ? 'speech.webm' : 'speech.mp4', { type: mime }));
          const last = messagesRef.current.filter((m) => m.role === 'assistant').slice(-1)[0];
          if (last) form.append('prompt', last.text.slice(0, 200));
          const { text: heard } = await eapi<{ text: string }>('stt', { form });
          if (!heard) {
            setPhase('idle');
            setError("Je n'ai pas compris l'audio. Réessayez.");
            return;
          }
          await doTurn(heard);
        } catch (e) {
          setPhase('idle');
          setError(e instanceof Error ? `${e.message} — vous pouvez aussi écrire votre réponse.` : 'Erreur de transcription');
        }
      };
      recorderRef.current = rec;
      recStartRef.current = Date.now();
      rec.start();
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
    try {
      const token = await eapi<{ value: string }>('session', { body: { action: 'realtime-token', sessionId: s.id } });
      if (stale()) return;
      const pc = new RTCPeerConnection();
      pcRef.current = pc;
      const audioEl = new Audio();
      audioEl.autoplay = true;
      pc.ontrack = (e) => {
        audioEl.srcObject = e.streams[0];
      };
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (stale()) {
        stream.getTracks().forEach((t) => t.stop());
        pc.close();
        return;
      }
      streamRef.current = stream;
      stream.getTracks().forEach((t) => pc.addTrack(t, stream));

      const dc = pc.createDataChannel('oai-events');
      dc.onopen = () => {
        setRealtimeLive(true);
        setPhase('listening');
        dcRef.current = dc;
        dc.send(JSON.stringify({ type: 'response.create' }));
      };
      // Demi-duplex : sur iPhone, le micro capte la voix du coach (écho) et déclenche de fausses « réponses » de l'utilisateur.
      // On coupe donc le micro pendant que le coach parle, sauf si l'interruption (casque) est activée.
      const setMic = (enabled: boolean) => streamRef.current?.getAudioTracks().forEach((t) => (t.enabled = enabled));
      const sendRealtime = (payload: Record<string, unknown>) => {
        try {
          if (dc.readyState === 'open') dc.send(JSON.stringify(payload));
        } catch {
          /* canal fermé */
        }
      };
      dc.onmessage = (event) => {
        try {
          const ev = JSON.parse(event.data);
          if (ev.type === 'conversation.item.input_audio_transcription.completed') {
            const heard = String(ev.transcript || '').trim();
            if (isEchoOrNoise(heard, messagesRef.current)) return;
            pushRealtimeMessage(s.id, 'user', heard);
            // La réponse n'est déclenchée qu'ici, sur une vraie parole transcrite : jamais sur du bruit ou de l'écho.
            if (!responseActiveRef.current && Date.now() - lastResponseAtRef.current > 800 && !wrapUpRef.current) {
              sendRealtime({ type: 'response.create' });
            }
          } else if (ev.type === 'response.output_audio_transcript.done' && ev.transcript?.trim()) {
            pushRealtimeMessage(s.id, 'assistant', ev.transcript.trim());
          } else if (ev.type === 'response.created') {
            responseActiveRef.current = true;
            lastResponseAtRef.current = Date.now();
            setPhase('speaking');
          } else if (ev.type === 'response.done') {
            responseActiveRef.current = false;
            if (ev.response?.usage) usagesRef.current.push(ev.response.usage);
            setPhase('listening');
          } else if (ev.type === 'output_audio_buffer.started') {
            if (unmuteTimerRef.current) clearTimeout(unmuteTimerRef.current);
            if (!bargeInRef.current) setMic(false);
            setPhase('speaking');
          } else if (ev.type === 'output_audio_buffer.stopped') {
            if (unmuteTimerRef.current) clearTimeout(unmuteTimerRef.current);
            unmuteTimerRef.current = setTimeout(() => {
              setMic(true);
              sendRealtime({ type: 'input_audio_buffer.clear' });
            }, 700);
            setPhase('listening');
          } else if (ev.type === 'input_audio_buffer.speech_started') {
            setPhase('listening');
          }
        } catch {
          /* événement non JSON ignoré */
        }
      };
      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed') fallbackToTurn('Connexion temps réel interrompue.');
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
      const denied = e instanceof DOMException && e.name === 'NotAllowedError';
      await fallbackToTurn(
        denied
          ? 'Accès au micro refusé : passage en mode écrit/enregistrement.'
          : `Temps réel indisponible (${e instanceof Error ? e.message : 'erreur'}). Mode standard activé.`,
        s
      );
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
    const dc = dcRef.current;
    if (dc?.readyState === 'open') {
      dc.send(JSON.stringify({ type: 'response.cancel' }));
      dc.send(JSON.stringify({ type: 'output_audio_buffer.clear' }));
    }
    streamRef.current?.getAudioTracks().forEach((t) => (t.enabled = true));
  }

  function toggleBargeIn() {
    const next = !bargeInRef.current;
    bargeInRef.current = next;
    setBargeIn(next);
    window.localStorage.setItem('english-barge-in', next ? '1' : '0');
    if (next) streamRef.current?.getAudioTracks().forEach((t) => (t.enabled = true));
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
    if (unmuteTimerRef.current) clearTimeout(unmuteTimerRef.current);
    responseActiveRef.current = false;
    pc.getSenders().forEach((sender) => sender.track?.stop());
    pc.close();
    pcRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setRealtimeLive(false);
    setPhase('idle');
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
    window.localStorage.setItem('english-voice-mode', 'turn');
    const target = s || session;
    if (target && messagesRef.current.length === 0) await doTurn(undefined, target);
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
      try {
        dcRef.current?.send(
          JSON.stringify({
            type: 'response.create',
            response: { instructions: 'Time is up. Say one short closing sentence (max 15 words), thank the learner, and do not ask any question.' },
          })
        );
      } catch {
        /* canal fermé */
      }
    }
    if ((sinceStart >= target + 30 || connected >= target + 60) && !autoFinishRef.current) {
      autoFinishRef.current = true;
      void finish(false);
    }
  };

  useEffect(() => {
    if (!realtimeLive) return;
    const check = () => deadlinesRef.current();
    const timer = setInterval(check, 1000);
    document.addEventListener('visibilitychange', check);
    window.addEventListener('pageshow', check);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('pageshow', check);
    };
  }, [realtimeLive]);

  async function switchMode() {
    if (!session) return;
    if (realtime) {
      window.localStorage.setItem('english-voice-mode', 'turn');
      closeRealtime();
      setRealtime(false);
    } else {
      window.localStorage.setItem('english-voice-mode', 'realtime');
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
        speak={(t, o) => speak(t, { slow: o?.slow })}
      />
      </>
    );
  }

  const remaining = session ? Math.max(session.target_minutes * 60 - elapsed, 0) : 0;
  const phaseLabel =
    phase === 'listening' ? "Je t'écoute…" : phase === 'thinking' ? 'Réflexion…' : phase === 'speaking' ? 'Le coach parle…' : 'À toi de parler';

  return (
    <div className="flex flex-col h-[calc(100dvh-11rem)] min-h-[480px]">
      <div className="flex items-center justify-between gap-2 pb-3">
        <div className="min-w-0">
          <div className="text-sm font-semibold truncate">{session?.title || 'Chargement…'}</div>
          <div className="text-xs text-white/50">
            {formatDuration(elapsed)} · temps restant {formatDuration(remaining)}
            {realtime && realtimeLive ? ' · temps réel' : ''}
          </div>
        </div>
        <div className={`shrink-0 font-mono text-lg font-semibold tabular-nums ${remaining <= 30 ? 'text-rose-300' : 'text-white'}`} aria-label="Temps restant">
          {formatDuration(remaining)}
        </div>
        <button onClick={() => finish(false)} disabled={ending || !session} className="shrink-0 rounded-xl bg-rose-500/20 text-rose-200 px-3 py-2 text-sm font-medium disabled:opacity-40">
          {ending ? 'Bilan…' : reportFailed ? 'Relancer le bilan' : 'Terminer'}
        </button>
      </div>

      <div ref={scrollRef} className="flex-1 overflow-y-auto space-y-3 rounded-2xl border border-white/10 bg-white/5 p-3">
        {!showTranscript && messages.length > 0 && (
          <div className="text-center text-sm text-white/40 py-8">Transcription masquée — concentrez-vous sur l&apos;écoute.</div>
        )}
        {showTranscript &&
          messages.map((m, i) => (
            <div key={i} className={m.role === 'user' ? 'flex justify-end' : 'flex justify-start'}>
              <div className={`max-w-[88%] rounded-2xl px-3 py-2 text-sm ${m.role === 'user' ? 'bg-indigo-600 text-white' : 'bg-white/10 text-white'}`}>
                <div>{m.text}</div>
                {showTranslation && m.translationFr && <div className="mt-1 text-xs text-white/60 italic">{m.translationFr}</div>}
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

      {error && <div className="mt-2 rounded-xl bg-rose-500/15 border border-rose-400/30 px-3 py-2 text-xs text-rose-100">{error}</div>}
      {done && <div className="mt-2 rounded-xl bg-emerald-500/15 border border-emerald-400/30 px-3 py-2 text-xs text-emerald-100">Objectif atteint : terminez la session pour obtenir votre bilan.</div>}

      <div className="pt-3 space-y-3">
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

        <div className="text-center text-xs text-white/60">{phaseLabel}</div>
        <div className="flex items-center justify-center gap-4">
          <button onClick={() => lastCoach && say(lastCoach.text)} disabled={!lastCoach} className="h-12 w-12 rounded-full bg-white/10 text-lg disabled:opacity-30" aria-label="Réécouter">🔁</button>
          {!realtime && !textOnly && (
            <button
              onClick={toggleMic}
              disabled={!session || phase === 'thinking'}
              aria-label="Microphone"
              className={`h-20 w-20 rounded-full text-3xl shadow-lg transition ${phase === 'listening' ? 'bg-rose-500 animate-pulse' : 'bg-indigo-600 hover:bg-indigo-500'} disabled:opacity-40`}
            >
              🎤
            </button>
          )}
          {realtime && (
            <div className={`h-20 w-20 rounded-full flex items-center justify-center text-3xl ${phase === 'speaking' ? 'bg-sky-500 animate-pulse' : realtimeLive ? 'bg-emerald-500/80' : 'bg-white/10'}`}>
              {phase === 'speaking' ? '🔊' : '🎙️'}
            </div>
          )}
          <button
            onClick={() => {
              setSlow(true);
              if (lastCoach) void speak(lastCoach.text, { slow: true });
            }}
            disabled={!lastCoach}
            className="h-12 w-12 rounded-full bg-white/10 text-lg disabled:opacity-30"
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
          {realtime && realtimeLive && phase === 'speaking' && <Chip onClick={interruptCoach}>Interrompre</Chip>}
          {realtime && <Chip active={bargeIn} onClick={toggleBargeIn}>Interruption à la voix (casque) : {bargeIn ? 'oui' : 'non'}</Chip>}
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
