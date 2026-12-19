import { z } from 'zod';
import { CEFR_LEVELS, ENGLISH_VOICES, SESSION_KINDS, VOCAB_CATEGORIES } from './config';

const score = z.coerce.number().min(0).max(100).catch(0);
const str = (max = 500) => z.string().trim().max(max);
const category = z.enum(VOCAB_CATEGORIES).catch('expressions');

export const MistakeSchema = z.object({
  category: str(40).default('grammar'),
  severity: z.enum(['blocking', 'minor']).catch('minor'),
  original: str(400),
  corrected: str(400),
  natural: str(400).optional().nullable(),
  explanationFr: str(600).default(''),
  rule: str(120).optional().nullable(),
});

export const ExpressionSchema = z.object({
  term: str(160).min(1),
  translation: str(200).default(''),
  example: str(300).default(''),
  category,
});

export const SessionReportSchema = z.object({
  sessionType: str(40).default('conversation'),
  objective: str(300).default(''),
  exercises: z
    .array(z.object({ prompt: str(300), userAnswer: str(500).optional().default(''), correct: z.boolean().catch(false) }))
    .max(30)
    .default([]),
  correctCount: z.coerce.number().int().min(0).catch(0),
  mistakes: z.array(MistakeSchema).max(30).default([]),
  newExpressions: z.array(ExpressionSchema).max(20).default([]),
  toReview: z.array(ExpressionSchema).max(20).default([]),
  masteredTerms: z.array(str(160)).max(30).default([]),
  grammarPoints: z
    .array(
      z.object({
        topic: str(80).min(1),
        kind: z.enum(['grammar', 'conjugation', 'sentence']).catch('grammar'),
        correct: z.boolean().catch(false),
      })
    )
    .max(20)
    .default([]),
  indicators: z
    .object({
      listening: score.optional(),
      speaking: score.optional(),
      vocabulary: score.optional(),
      conjugation: score.optional(),
      grammar: score.optional(),
      fluency: score.optional(),
    })
    .default({}),
  recommendations: z.array(str(300)).max(8).default([]),
  summaryFr: str(900).default(''),
});
export type SessionReport = z.infer<typeof SessionReportSchema>;

export const AssessmentResultSchema = z.object({
  cefr: z.enum(CEFR_LEVELS).catch('A2'),
  listening: score,
  speaking: score,
  vocabulary: score,
  conjugation: score,
  grammar: score,
  fluency: score,
  recurringDifficulties: z.array(str(200)).max(10).default([]),
  strengths: z.array(str(200)).max(8).default([]),
  summaryFr: str(1200).default(''),
  suggestedFocusDays: z
    .array(z.object({ day: z.coerce.number().int().min(1).max(60), extraFocus: str(200) }))
    .max(30)
    .default([]),
  report: SessionReportSchema.partial().optional(),
});
export type AssessmentResult = z.infer<typeof AssessmentResultSchema>;

export const ChatTurnSchema = z.object({
  reply: str(1500).min(1),
  translationFr: str(1500).optional().default(''),
  correction: z
    .object({
      original: str(400),
      corrected: str(400),
      natural: str(400).optional().nullable(),
      explanationFr: str(600).default(''),
      severity: z.enum(['blocking', 'minor']).catch('minor'),
    })
    .nullable()
    .optional(),
  done: z.boolean().optional().default(false),
});
export type ChatTurn = z.infer<typeof ChatTurnSchema>;

export const DailyReportAISchema = z.object({
  progressFr: z.array(str(300)).max(6).default([]),
  toReviewFr: z.array(str(300)).max(8).default([]),
  tomorrowObjectives: z.array(str(300)).max(6).default([]),
  tomorrowFocus: str(400).default(''),
  summaryFr: str(900).default(''),
});

export const ContextSuggestionSchema = z.object({
  jargon: z.array(str(120)).max(40).default([]),
  interlocutors: z.array(str(160)).max(15).default([]),
  products: z.array(str(200)).max(15).default([]),
  meetingTopics: z.array(str(200)).max(10).default([]),
});

export const TranscriptMessageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  text: str(4000).min(1),
  at: z.string().optional(),
});
export type TranscriptMessage = z.infer<typeof TranscriptMessageSchema>;

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

export const SettingsInputSchema = z
  .object({
    enabled: z.boolean(),
    mode: z.enum(['intensive', 'standard', 'flexible']),
    timezone: z.string().max(64),
    start_time: time,
    end_time: time,
    interval_minutes: z.coerce.number().int().min(15).max(480),
    session_minutes: z.coerce.number().int().min(2).max(30),
    program_days: z.coerce.number().int().min(5).max(60),
    days_of_week: z.array(z.coerce.number().int().min(1).max(7)).min(1).max(7),
    lunch_start: time,
    lunch_end: time,
    unavailable: z
      .array(z.object({ from: z.string().max(40), to: z.string().max(40), label: z.string().max(80).optional() }))
      .max(20),
    daily_goal_minutes: z.coerce.number().int().min(5).max(240),
    voice: z.enum(ENGLISH_VOICES),
    speech_speed: z.coerce.number().min(0.6).max(1.4),
    difficulty: z.enum(['adaptive', 'easy', 'medium', 'hard']),
    oral_ratio: z.coerce.number().int().min(0).max(100),
    explain_lang: z.enum(['fr', 'en']),
    themes: z.array(z.string().max(60)).max(20),
    strictness: z.enum(['lenient', 'balanced', 'strict']),
    daily_budget_usd: z.coerce.number().min(0.1).max(100),
    retain_conversations: z.boolean(),
    retention_days: z.coerce.number().int().min(1).max(3650),
    keep_audio: z.boolean(),
  })
  .partial();

export const SessionKindSchema = z.enum(SESSION_KINDS);
