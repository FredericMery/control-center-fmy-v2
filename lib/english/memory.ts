import { getSupabaseAdminClient } from '@/lib/supabase/admin';
import { nextSrs, SRS_INTERVALS_MIN } from './srs';
import type { SessionReport } from './schemas';

export const termKey = (term: string) => term.trim().toLowerCase().replace(/\s+/g, ' ');

type VocabInput = { term: string; translation?: string; example?: string; category?: string };

export async function upsertVocabulary(
  userId: string,
  items: VocabInput[],
  source: 'exercise' | 'manual' | 'assessment'
) {
  const supabase = getSupabaseAdminClient();
  const unique = new Map(items.filter((i) => i.term.trim()).map((i) => [termKey(i.term), i]));
  if (unique.size === 0) return 0;

  const { data: existing } = await supabase
    .from('english_vocabulary')
    .select('term_key')
    .eq('user_id', userId)
    .in('term_key', [...unique.keys()]);
  const known = new Set((existing || []).map((e) => e.term_key as string));

  const fresh = [...unique.entries()]
    .filter(([key]) => !known.has(key))
    .map(([key, v]) => ({
      user_id: userId,
      term: v.term.trim(),
      term_key: key,
      translation: v.translation || '',
      example: v.example || '',
      category: v.category || 'expressions',
      source,
      times_seen: 1,
      next_review_at: new Date(Date.now() + SRS_INTERVALS_MIN[0] * 60_000).toISOString(),
    }));
  if (fresh.length) await supabase.from('english_vocabulary').insert(fresh);
  return fresh.length;
}

export async function reviewVocabulary(userId: string, term: string, correct: boolean) {
  const supabase = getSupabaseAdminClient();
  const { data: row } = await supabase
    .from('english_vocabulary')
    .select('*')
    .eq('user_id', userId)
    .eq('term_key', termKey(term))
    .maybeSingle();
  if (!row) return null;

  const next = nextSrs(
    {
      step: row.step,
      streak: row.streak,
      mastery: row.mastery,
      timesSeen: row.times_seen,
      timesCorrect: row.times_correct,
      timesWrong: row.times_wrong,
    },
    correct
  );
  const { data } = await supabase
    .from('english_vocabulary')
    .update({
      step: next.step,
      streak: next.streak,
      mastery: next.mastery,
      times_seen: next.timesSeen,
      times_correct: next.timesCorrect,
      times_wrong: next.timesWrong,
      last_reviewed_at: new Date().toISOString(),
      next_review_at: next.nextReviewAt.toISOString(),
    })
    .eq('id', row.id)
    .eq('user_id', userId)
    .select('*')
    .single();
  return data;
}

async function trackGrammar(userId: string, topic: string, kind: string, correct: boolean) {
  const supabase = getSupabaseAdminClient();
  const { data: row } = await supabase
    .from('english_grammar_progress')
    .select('*')
    .eq('user_id', userId)
    .eq('topic', topic)
    .maybeSingle();

  const next = nextSrs(
    {
      step: row?.step ?? 0,
      streak: row?.streak ?? 0,
      mastery: row?.mastery ?? 0,
      timesSeen: row?.attempts ?? 0,
      timesCorrect: row?.correct ?? 0,
      timesWrong: 0,
    },
    correct
  );
  await supabase.from('english_grammar_progress').upsert(
    {
      user_id: userId,
      topic,
      kind,
      attempts: next.timesSeen,
      correct: next.timesCorrect,
      streak: next.streak,
      step: next.step,
      mastery: next.mastery,
      last_practiced_at: new Date().toISOString(),
      next_review_at: next.nextReviewAt.toISOString(),
    },
    { onConflict: 'user_id,topic' }
  );
}

// Applique un bilan validé : vocabulaire, répétition espacée, erreurs, grammaire, indicateurs du profil.
export async function applySessionReport(userId: string, sessionId: string, report: SessionReport) {
  const supabase = getSupabaseAdminClient();

  await upsertVocabulary(userId, report.newExpressions, 'exercise');
  await upsertVocabulary(userId, report.toReview, 'exercise');
  for (const item of report.toReview) await reviewVocabulary(userId, item.term, false);
  for (const term of report.masteredTerms) await reviewVocabulary(userId, term, true);

  for (const m of report.mistakes) {
    const { data: same } = await supabase
      .from('english_mistakes')
      .select('id,occurrences')
      .eq('user_id', userId)
      .eq('corrected', m.corrected)
      .eq('resolved', false)
      .limit(1)
      .maybeSingle();
    if (same) {
      await supabase.from('english_mistakes').update({ occurrences: same.occurrences + 1 }).eq('id', same.id).eq('user_id', userId);
    } else {
      await supabase.from('english_mistakes').insert({
        user_id: userId,
        session_id: sessionId,
        category: m.category,
        severity: m.severity,
        original: m.original,
        corrected: m.corrected,
        natural_version: m.natural || null,
        explanation_fr: m.explanationFr,
        rule: m.rule || null,
      });
    }
  }

  for (const g of report.grammarPoints) await trackGrammar(userId, g.topic, g.kind, g.correct);

  if (report.exercises.length) {
    await supabase.from('english_exercise_results').insert(
      report.exercises.map((e) => ({
        user_id: userId,
        session_id: sessionId,
        kind: report.sessionType,
        prompt: e.prompt,
        user_answer: e.userAnswer,
        correct: e.correct,
      }))
    );
  }

  await blendProfileIndicators(userId, report.indicators);
}

// Moyenne pondérée (70 % historique / 30 % session) : un seul résultat ne bouleverse pas le profil.
export async function blendProfileIndicators(userId: string, indicators: SessionReport['indicators']) {
  const supabase = getSupabaseAdminClient();
  const keys = ['listening', 'speaking', 'vocabulary', 'conjugation', 'grammar', 'fluency'] as const;
  const { data: profile } = await supabase.from('english_profiles').select('*').eq('user_id', userId).maybeSingle();

  const patch: Record<string, number> = {};
  for (const key of keys) {
    const value = indicators[key];
    if (typeof value !== 'number') continue;
    const prev = profile?.[key];
    patch[key] = typeof prev === 'number' ? Math.round(prev * 0.7 + value * 0.3) : Math.round(value);
  }
  if (Object.keys(patch).length === 0) return;

  await supabase
    .from('english_profiles')
    .upsert({ user_id: userId, ...patch, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
}
