import { SignJWT, jwtVerify } from 'jose';
import { getBudgetState } from './budgetV2';
import * as webpush from 'web-push';
import { getSupabaseAdminClient } from '@/lib/supabase/admin';
import { realtimeModelForKind, SESSION_KIND_LABELS, type SessionKind } from './config';
import { canProposePaidSession } from './budgetGate';
import { realtimeReserveUsd } from './billing';
import { getBudgetUsd, getTodaySpendUsd } from './openai';
import { getScenario } from './curriculum';
import { reviewObjectiveHint } from './selector';
import { suggestNextExercise } from './selectorData';
import { currentDayNumber, getActiveProgram, getDailyPlan, type ProgramRow } from './program';
import { blockedReason, computeDueSlot, getLocalTime, toMinutes } from './scheduler';
import type { EnglishSettings } from './settings';
import { adaptProgram } from './programAdaptData';
import { dueQuizSlot, mulberry32, hashString, normalizeQuizPrefs, planQuizSlots, quizNoticeCopy } from './quizEngine';
import { createNotice, getQuizPrefs, listNotices, noticeContext, snoozedNoticesDue, updateNotice } from './quizData';

function actionSecret() {
  const secret = process.env.ENGLISH_ACTION_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw new Error('ENGLISH_ACTION_SECRET ou SUPABASE_SERVICE_ROLE_KEY requis');
  return new TextEncoder().encode(secret);
}

// Jeton à usage limité : permet aux boutons de la notification (sans cookie) d'agir sur UNE session.
export async function signActionToken(userId: string, sessionId: string) {
  return new SignJWT({ sid: sessionId })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(userId)
    .setExpirationTime('12h')
    .sign(actionSecret());
}

export async function verifyActionToken(token: string): Promise<{ userId: string; sessionId: string } | null> {
  try {
    const { payload } = await jwtVerify(token, actionSecret());
    if (!payload.sub || typeof payload.sid !== 'string') return null;
    return { userId: payload.sub, sessionId: payload.sid };
  } catch {
    return null;
  }
}

let vapidReady = false;
function ensureVapid() {
  if (vapidReady) return;
  const publicKey = String(process.env.VAPID_PUBLIC_KEY || '').trim();
  const privateKey = String(process.env.VAPID_PRIVATE_KEY || '').trim();
  if (!publicKey || !privateKey) throw new Error('VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY manquantes');
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:fred@controlcenter.com', publicKey, privateKey);
  vapidReady = true;
}

export async function sendPush(userId: string, payload: Record<string, unknown>): Promise<number> {
  ensureVapid();
  const supabase = getSupabaseAdminClient();
  const { data: subs } = await supabase.from('push_subscriptions').select('*').eq('user_id', userId);
  let sent = 0;
  for (const sub of subs || []) {
    try {
      await webpush.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        JSON.stringify(payload),
        { TTL: 3600 }
      );
      sent += 1;
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) {
        await supabase.from('push_subscriptions').delete().eq('id', sub.id).eq('user_id', userId);
      } else {
        console.error('[english] push error:', status || err);
      }
    }
  }
  return sent;
}

export function notificationCopy(kind: SessionKind, theme: string, extra?: { scenarioTitle?: string; term?: string }) {
  const t = theme || 'ton anglais professionnel';
  switch (kind) {
    case 'conversation':
      return `5 minutes pour parler de : ${t}.`;
    case 'listening':
      return 'Saurais-tu comprendre un court message professionnel en anglais ?';
    case 'translation':
      return 'Saurais-tu expliquer tes résultats ou ton activité en anglais ? Traduction orale.';
    case 'conjugation':
      return 'Il est temps de revoir tes erreurs de conjugaison.';
    case 'sentence':
      return 'Construis des phrases polies et nuancées pour tes réunions.';
    case 'pronunciation':
      return 'Répète une phrase clé et travaille ta prononciation.';
    case 'writing':
      return 'Réponds à un email professionnel en anglais.';
    case 'flashcards':
      return 'Apprends cinq nouvelles expressions commerciales.';
    case 'review':
      return extra?.term ? `Revois : « ${extra.term} » et d'autres expressions fragiles.` : 'Révise tes expressions à consolider.';
    case 'scenario':
      return extra?.scenarioTitle ? `Ton coach souhaite simuler : ${extra.scenarioTitle}.` : 'Ton coach souhaite simuler une réunion.';
    case 'final_assessment':
      return 'Ton évaluation finale est prête : une réunion simulée complète.';
    case 'daily_summary':
      return 'Ton bilan du jour est prêt. Une courte conversation de synthèse ?';
    default:
      return `${SESSION_KIND_LABELS[kind]} — 5 minutes.`;
  }
}

async function pushSession(userId: string, session: { id: string; kind: SessionKind; title: string }, body: string) {
  const actionToken = await signActionToken(userId, session.id);
  const url = session.kind === 'daily_summary' ? '/dashboard/english/report' : `/dashboard/english/session/${session.id}`;
  const sent = await sendPush(userId, {
    title: 'English Coach',
    message: body,
    body,
    url,
    tag: `english-${session.id}`,
    sessionId: session.id,
    actionToken,
    kind: 'english',
  });
  if (sent > 0) {
    await getSupabaseAdminClient()
      .from('english_sessions')
      .update({ status: 'notified', notified_at: new Date().toISOString() })
      .eq('id', session.id)
      .eq('user_id', userId);
  }
  return sent;
}

export type CronPlanned = { userId: string; type: 'session' | 'renotify' | 'daily_summary' | 'quiz'; kind?: string; title?: string };
export type CronSummary = { users: number; created: number; renotified: number; skipped: Record<string, number>; planned: CronPlanned[]; dryRun: boolean };
export type CronOptions = { userId?: string; dryRun?: boolean };

// `userId` limite l'exécution à un seul utilisateur ; `dryRun` n'écrit rien et n'envoie aucune notification.
export async function runNotificationCron(now = new Date(), opts: CronOptions = {}): Promise<CronSummary> {
  const supabase = getSupabaseAdminClient();
  const dry = Boolean(opts.dryRun);
  const summary: CronSummary = { users: 0, created: 0, renotified: 0, skipped: {}, planned: [], dryRun: dry };
  const skip = (reason: string) => {
    summary.skipped[reason] = (summary.skipped[reason] || 0) + 1;
  };

  const subsQuery = supabase.from('push_subscriptions').select('user_id');
  const { data: subs } = await (opts.userId ? subsQuery.eq('user_id', opts.userId) : subsQuery);
  const subscribed = new Set((subs || []).map((s) => s.user_id as string));
  if (subscribed.size === 0) return summary;

  const { data: allSettings } = await supabase
    .from('english_notification_settings')
    .select('*')
    .eq('enabled', true)
    .in('user_id', [...subscribed]);

  for (const settings of (allSettings || []) as EnglishSettings[]) {
    summary.users += 1;
    const userId = settings.user_id;
    try {
      const program = await getActiveProgram(userId);
      if (!program) {
        skip('no-program');
        continue;
      }
      const day = currentDayNumber(program, settings.timezone, now);
      if (day < 1 || day > program.days) {
        skip('program-out-of-range');
        continue;
      }

      // 1) Sessions reportées arrivées à échéance : on relance la même session (pas de nouvelle).
      const { data: snoozed } = await supabase
        .from('english_sessions')
        .select('id,kind,title,objective')
        .eq('user_id', userId)
        .eq('status', 'snoozed')
        .lte('snoozed_until', now.toISOString())
        .limit(1);
      if (snoozed?.length) {
        const s = snoozed[0];
        if (dry) {
          summary.planned.push({ userId, type: 'renotify', kind: s.kind, title: s.title });
        } else {
          await pushSession(userId, { id: s.id, kind: s.kind as SessionKind, title: s.title }, s.objective || s.title);
        }
        summary.renotified += 1;
        continue;
      }

      // 2) Anti-accumulation : les sessions non ouvertes depuis plus d'une heure expirent.
      const staleBefore = new Date(now.getTime() - 60 * 60_000).toISOString();
      if (!dry) {
        await supabase
          .from('english_sessions')
          .update({ status: 'expired' })
          .eq('user_id', userId)
          .in('status', ['planned', 'notified'])
          .lt('scheduled_at', staleBefore);
      }

      const { count: pending } = await supabase
        .from('english_sessions')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', userId)
        .in('status', ['notified', 'snoozed']);
      const local = getLocalTime(now, settings.timezone);

      // 2 bis) Quiz surprise : remplace une sollicitation classique. Aucun appel IA ici : le quiz n'est généré que lorsque l'utilisateur le lance.
      if ((pending || 0) === 0 && !blockedReason(settings, now) && local.minutes < toMinutes(settings.end_time)) {
        const quizPlanned = await planQuizNotification(userId, settings, now, local, dry);
        if (quizPlanned) {
          if (dry) summary.planned.push({ userId, type: 'quiz', kind: 'quiz', title: 'Quiz surprise' });
          summary.created += 1;
          continue;
        }
      }

      // 3) Bilan de fin de journée, juste après l'heure de fin.
      const endMin = toMinutes(settings.end_time);
      if (!blockedReason(settings, now) && settings.days_of_week.includes(local.isoDow) && local.minutes > endMin && local.minutes <= endMin + 45) {
        if (dry) {
          summary.planned.push({ userId, type: 'daily_summary', kind: 'daily_summary', title: 'Bilan du jour' });
          continue;
        }
        // Adaptation quotidienne automatique du programme (code seul, idempotente, sans IA).
        await adaptProgram(userId, program, settings, now).catch((e) => console.error('[english] program adaptation failed', e instanceof Error ? e.message : e));
        await createAndPush(userId, program, settings, {
          kind: 'daily_summary',
          slotKey: `report-${local.date}`,
          day,
          title: 'Bilan du jour',
          objective: notificationCopy('daily_summary', ''),
          body: notificationCopy('daily_summary', ''),
          targetMinutes: 8,
        })
          .then((created) => created && (summary.created += 1))
          .catch((e) => console.error('[english] report notify failed', e));
        continue;
      }

      const decision = computeDueSlot(settings, now);
      if (!decision.due) {
        skip(decision.reason);
        continue;
      }
      if ((pending || 0) > 0) {
        skip('pending-session');
        continue;
      }

      // Aucune session payante proposée si le budget du jour ne couvre plus la réservation d'une session.
      const [spentToday, budgetUsd] = await Promise.all([getTodaySpendUsd(userId), getBudgetUsd(userId)]);
      const needUsd = realtimeReserveUsd(realtimeModelForKind('conversation'), settings.session_minutes);
      const bs = await getBudgetState(userId);
      const blockedV2 = bs
        ? bs.remaining_daily < needUsd || (bs.program_enforced && bs.remaining_program !== null && bs.remaining_program < needUsd)
        : false;
      if (blockedV2 || (!bs && !canProposePaidSession(budgetUsd, spentToday, needUsd))) {
        skip('budget');
        continue;
      }

      const todayStart = new Date(now.getTime() - 24 * 3_600_000).toISOString();
      const { data: todays } = await supabase
        .from('english_sessions')
        .select('kind,status,duration_sec,slot_key')
        .eq('user_id', userId)
        .gte('created_at', todayStart);
      const todaysRows = (todays || []).filter((r) => String(r.slot_key || '').startsWith(local.date));

      if (settings.mode === 'flexible') {
        const doneSec = todaysRows.reduce((sum, r) => sum + (r.duration_sec || 0), 0);
        if (doneSec >= settings.daily_goal_minutes * 60) {
          skip('goal-reached');
          continue;
        }
      }

      const plan = await getDailyPlan(userId, program.id, day);

      // Le code décide (sélecteur déterministe, sans IA) ; en cas d'erreur, ancienne rotation en secours.
      const pick = await suggestNextExercise(userId, settings, now, todaysRows.length);
      let kind = pick.kind as SessionKind;
      if (program.kind === 'main' && day === program.days && !todaysRows.some((r) => r.kind === 'final_assessment')) {
        kind = 'final_assessment';
      }

      const scenario = kind === 'scenario' ? getScenario(pick.scenarioId) : undefined;
      if (kind === 'scenario' && !scenario) kind = 'conversation';
      const reason = { source: pick.source, category: pick.category, phase: pick.phase, reason: pick.reason, ...(pick.reviewFocus ? { reviewFocus: pick.reviewFocus } : {}) };

      const theme = plan?.theme || '';
      let term: string | undefined;
      if (kind === 'review') {
        const { data: first } = await supabase
          .from('english_vocabulary')
          .select('term')
          .eq('user_id', userId)
          .lte('next_review_at', now.toISOString())
          .order('mastery', { ascending: true })
          .limit(1);
        term = first?.[0]?.term;
      }
      const body = notificationCopy(kind, theme, { scenarioTitle: scenario?.title, term });

      if (dry) {
        summary.planned.push({ userId, type: 'session', kind, title: SESSION_KIND_LABELS[kind] });
        continue;
      }
      const created = await createAndPush(userId, program, settings, {
        kind,
        slotKey: decision.slotKey,
        day,
        title: SESSION_KIND_LABELS[kind],
        objective: kind === 'review' && pick.reviewFocus ? `${body} ${reviewObjectiveHint(pick.reviewFocus)}` : body,
        body,
        selectionReason: reason,
        scenarioId: scenario?.id,
        topic: theme,
        targetMinutes: kind === 'final_assessment' ? 18 : scenario ? scenario.defaultMinutes : settings.session_minutes,
      });
      if (created) summary.created += 1;
      else skip('duplicate-slot');
    } catch (error) {
      console.error('[english] cron user failed:', userId, error instanceof Error ? error.message : error);
      skip('error');
    }
  }
  return summary;
}

async function createAndPush(
  userId: string,
  program: ProgramRow,
  _settings: EnglishSettings,
  input: {
    kind: SessionKind;
    slotKey: string;
    day: number;
    title: string;
    objective: string;
    body: string;
    scenarioId?: string;
    topic?: string;
    targetMinutes: number;
    selectionReason?: Record<string, unknown>;
  }
): Promise<boolean> {
  const supabase = getSupabaseAdminClient();
  // L'index unique (user_id, slot_key) garantit l'absence de doublon même si le cron s'exécute deux fois.
  const row = {
      user_id: userId,
      program_id: program.id,
      day_number: input.day,
      kind: input.kind,
      title: input.title,
      objective: input.objective,
      topic: input.topic || null,
      scenario_id: input.scenarioId || null,
      slot_key: input.slotKey,
      target_minutes: input.targetMinutes,
      status: 'planned',
  };
  let { data, error } = await supabase
    .from('english_sessions')
    .insert(input.selectionReason ? { ...row, selection_reason: input.selectionReason } : row)
    .select('id')
    .single();
  // La migration de l'étape 1 peut ne pas être appliquée : on réessaie sans la colonne.
  if (error && (error.code === '42703' || error.code === 'PGRST204') && input.selectionReason) {
    ({ data, error } = await supabase.from('english_sessions').insert(row).select('id').single());
  }
  if (error || !data) {
    if (error?.code === '23505') return false;
    throw new Error(error?.message || 'insert failed');
  }
  await pushSession(userId, { id: data.id, kind: input.kind, title: input.title }, input.body);
  return true;
}

const QUIZ_URL = '/dashboard/english/quiz?from=notif';

async function planQuizNotification(
  userId: string,
  settings: EnglishSettings,
  now: Date,
  local: { date: string; minutes: number; isoDow: number },
  dry: boolean
): Promise<boolean> {
  const supabase = getSupabaseAdminClient();
  const prefs = normalizeQuizPrefs(await getQuizPrefs(userId));
  if (!prefs.enabled) return false;

  // Pas de quiz en même temps qu'une séance pédagogique récente ou en cours.
  const recentFrom = new Date(now.getTime() - 20 * 60_000).toISOString();
  const { count: recent } = await supabase
    .from('english_sessions')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .or(`status.eq.in_progress,notified_at.gte.${recentFrom},started_at.gte.${recentFrom}`);
  if ((recent || 0) > 0) return false;

  // Quiz reporté arrivé à échéance.
  const due = await snoozedNoticesDue(userId, now.toISOString());
  if (due.length) {
    if (!dry) {
      await updateNotice(userId, due[0].id, { status: 'sent', sentAt: now.toISOString(), snoozeUntil: undefined });
      await sendPush(userId, { title: 'English Coach', message: 'Ton quiz reporté t\u2019attend : 20 questions.', body: 'Ton quiz reporté t\u2019attend : 20 questions.', url: QUIZ_URL, tag: 'english-quiz', kind: 'english' });
    }
    return true;
  }

  const slots = planQuizSlots(prefs, userId, local.date, local.isoDow, { start: settings.start_time.slice(0, 5), end: settings.end_time.slice(0, 5) });
  const notices = await listNotices(userId, local.date);
  const slot = dueQuizSlot(slots, local.minutes, notices);
  if (slot === null) return false;
  if (dry) return true;

  // Intervalle minimal entre deux quiz, mesuré sur les notifications réellement envoyées.
  const last = notices.filter((n) => n.sentAt).map((n) => Date.parse(n.sentAt as string)).sort((a, b) => b - a)[0];
  if (last && now.getTime() - last < prefs.minIntervalMin * 60_000) return false;

  await createNotice(userId, { date: local.date, slot, status: 'sent', sentAt: now.toISOString() });
  const ctx = await noticeContext(userId);
  const body = quizNoticeCopy(ctx, mulberry32(hashString(`${userId}|${local.date}|${slot}|copy`)));
  await sendPush(userId, { title: 'English Coach', message: body, body, url: QUIZ_URL, tag: 'english-quiz', kind: 'english' });
  return true;
}
