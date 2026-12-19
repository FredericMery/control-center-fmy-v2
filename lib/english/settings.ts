import { getSupabaseAdminClient } from '@/lib/supabase/admin';
import { SettingsInputSchema } from './schemas';

export type EnglishSettings = {
  user_id: string;
  enabled: boolean;
  mode: 'intensive' | 'standard' | 'flexible';
  timezone: string;
  start_time: string;
  end_time: string;
  interval_minutes: number;
  session_minutes: number;
  program_days: number;
  days_of_week: number[];
  lunch_start: string;
  lunch_end: string;
  unavailable: { from: string; to: string; label?: string }[];
  daily_goal_minutes: number;
  paused_until: string | null;
  snooze_until: string | null;
  voice: string;
  speech_speed: number;
  difficulty: string;
  oral_ratio: number;
  // Présent après la migration de l'étape 1 ; valeur par défaut 50/30/10/10 sinon.
  practice_mix?: { speaking: number; listening: number; writing: number; grammar: number };
  explain_lang: 'fr' | 'en';
  themes: string[];
  strictness: 'lenient' | 'balanced' | 'strict';
  daily_budget_usd: number;
  retain_conversations: boolean;
  retention_days: number;
  keep_audio: boolean;
};

// Charge les paramètres ; crée la ligne avec les valeurs par défaut de la base si elle n'existe pas.
export async function getSettings(userId: string): Promise<EnglishSettings> {
  const supabase = getSupabaseAdminClient();
  const existing = await supabase.from('english_notification_settings').select('*').eq('user_id', userId).maybeSingle();
  if (existing.data) return existing.data as EnglishSettings;

  const created = await supabase
    .from('english_notification_settings')
    .upsert({ user_id: userId }, { onConflict: 'user_id' })
    .select('*')
    .single();
  if (created.error) throw new Error(created.error.message);
  return created.data as EnglishSettings;
}

export async function updateSettings(userId: string, input: unknown): Promise<EnglishSettings> {
  const parsed = SettingsInputSchema.parse(input);
  await getSettings(userId);
  const { data, error } = await getSupabaseAdminClient()
    .from('english_notification_settings')
    .update({ ...parsed, updated_at: new Date().toISOString() })
    .eq('user_id', userId)
    .select('*')
    .single();
  if (error) throw new Error(error.message);
  return data as EnglishSettings;
}
