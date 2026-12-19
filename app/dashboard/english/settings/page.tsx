'use client';

import { useEffect, useState } from 'react';
import { eapi } from '@/components/english/client';
import { enablePushNotifications } from '@/components/english/push';
import { ENGLISH_VOICES } from '@/lib/english/config';

type S = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const DAYS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
const MODES = [
  { id: 'intensive', label: 'Intensif', hint: 'Une session toutes les 30 min' },
  { id: 'standard', label: 'Standard', hint: 'Une session par heure' },
  { id: 'flexible', label: 'Flexible', hint: 'Sessions libres, objectif quotidien' },
];

export default function SettingsPage() {
  const [s, setS] = useState<S | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [checks, setChecks] = useState<{ name: string; model: string; ok: boolean; detail: string }[] | null>(null);

  useEffect(() => {
    eapi<{ settings: S }>('settings').then((r) => setS(r.settings)).catch((e) => setMessage(e.message));
  }, []);

  if (!s) return <div className="text-white/50">{message || 'Chargement…'}</div>;
  const set = (patch: S) => setS({ ...s, ...patch });

  async function save(patch?: S) {
    setSaving(true);
    try {
      const body = patch || {
        ...s,
        timezone: s!.timezone,
      };
      const { settings } = await eapi<{ settings: S }>('settings', { method: 'PUT', body: stripMeta(body) });
      setS(settings);
      setMessage('Paramètres enregistrés.');
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Erreur');
    } finally {
      setSaving(false);
    }
  }

  const toggleDay = (d: number) => {
    const days: number[] = s.days_of_week.includes(d) ? s.days_of_week.filter((x: number) => x !== d) : [...s.days_of_week, d];
    if (days.length) set({ days_of_week: days.sort() });
  };

  async function testModels() {
    setChecks(null);
    try {
      setChecks((await eapi<{ checks: { name: string; model: string; ok: boolean; detail: string }[] }>('diagnostics', { method: 'POST', body: {} })).checks);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Test impossible');
    }
  }

  async function purge(scope: 'history' | 'all') {
    const warn = scope === 'all' ? 'Supprimer TOUTES vos données English Coach (profil, vocabulaire, programme, réglages) ? Irréversible.' : "Supprimer l'historique des conversations ?";
    if (!confirm(warn)) return;
    await eapi('data', { method: 'DELETE', body: { scope } });
    setMessage('Suppression effectuée.');
    if (scope === 'all') window.location.href = '/dashboard/english';
  }

  return (
    <div className="space-y-4 text-sm">
      <Card title="Mode d'apprentissage">
        <div className="grid grid-cols-3 gap-2">
          {MODES.map((m) => (
            <button key={m.id} onClick={() => save({ mode: m.id })} className={`rounded-xl border p-2 text-center ${s.mode === m.id ? 'border-indigo-400/60 bg-indigo-600/30' : 'border-white/10 bg-white/5'}`}>
              <div className="font-medium">{m.label}</div>
              <div className="text-[11px] text-white/50">{m.hint}</div>
            </button>
          ))}
        </div>
      </Card>

      <Card title="Notifications">
        <Toggle label="Sollicitations actives" checked={s.enabled} onChange={(v) => set({ enabled: v })} />
        <Row label="Début"><input type="time" value={s.start_time} onChange={(e) => set({ start_time: e.target.value })} className={inp} /></Row>
        <Row label="Fin"><input type="time" value={s.end_time} onChange={(e) => set({ end_time: e.target.value })} className={inp} /></Row>
        <Row label="Fréquence (min)"><input type="number" min={15} max={480} step={15} value={s.interval_minutes} onChange={(e) => set({ interval_minutes: Number(e.target.value) })} className={inp} /></Row>
        <Row label="Durée d'une session (min)"><input type="number" min={2} max={30} value={s.session_minutes} onChange={(e) => set({ session_minutes: Number(e.target.value) })} onBlur={() => save({ session_minutes: s.session_minutes })} className={inp} /></Row>
        <Row label="Pause déjeuner">
          <span className="flex gap-1"><input type="time" value={s.lunch_start} onChange={(e) => set({ lunch_start: e.target.value })} className={inp} /><input type="time" value={s.lunch_end} onChange={(e) => set({ lunch_end: e.target.value })} className={inp} /></span>
        </Row>
        <div className="flex flex-wrap gap-1 pt-1">
          {DAYS.map((d, i) => (
            <button key={d} onClick={() => toggleDay(i + 1)} className={`rounded-full border px-3 py-1 text-xs ${s.days_of_week.includes(i + 1) ? 'border-indigo-400/60 bg-indigo-600/40' : 'border-white/10 bg-white/5'}`}>{d}</button>
          ))}
        </div>
        <div className="space-y-1 pt-2">
          <div className="text-xs text-white/60">Périodes d&apos;indisponibilité</div>
          {(s.unavailable as { from: string; to: string; label?: string }[]).map((u, i) => (
            <div key={i} className="flex gap-1">
              <input type="datetime-local" value={u.from} onChange={(e) => set({ unavailable: s.unavailable.map((x: S, n: number) => (n === i ? { ...x, from: e.target.value } : x)) })} className={inp} />
              <input type="datetime-local" value={u.to} onChange={(e) => set({ unavailable: s.unavailable.map((x: S, n: number) => (n === i ? { ...x, to: e.target.value } : x)) })} className={inp} />
              <button onClick={() => set({ unavailable: s.unavailable.filter((_: S, n: number) => n !== i) })} className="text-rose-300">✕</button>
            </div>
          ))}
          <button onClick={() => set({ unavailable: [...s.unavailable, { from: '', to: '' }] })} className="rounded-lg bg-white/10 px-2 py-1 text-xs">+ Ajouter</button>
        </div>
        <div className="flex gap-2 pt-2">
          <button onClick={async () => setMessage((await enablePushNotifications()).message)} className="flex-1 rounded-lg bg-white/10 py-2 text-xs">Activer sur cet appareil</button>
        </div>
        <div className="text-xs text-white/40">Pour couper les rappels English, utilisez « Sollicitations actives » (les autres notifications de l&apos;application ne sont pas affectées).</div>
        <div className="text-xs text-white/40">Fuseau horaire : {s.timezone}</div>
      </Card>

      <Card title="Programme et objectifs">
        <Row label="Durée du programme (jours)"><input type="number" min={5} max={60} value={s.program_days} onChange={(e) => set({ program_days: Number(e.target.value) })} className={inp} /></Row>
        <Row label="Objectif quotidien (min)"><input type="number" min={5} max={240} value={s.daily_goal_minutes} onChange={(e) => set({ daily_goal_minutes: Number(e.target.value) })} className={inp} /></Row>
        <MixEditor value={s.practice_mix} onChange={(m) => set({ practice_mix: m })} />
        <Row label="Difficulté">
          <select value={s.difficulty} onChange={(e) => set({ difficulty: e.target.value })} className={inp}>
            <option value="adaptive">Adaptative</option><option value="easy">Facile</option><option value="medium">Moyenne</option><option value="hard">Avancée</option>
          </select>
        </Row>
        <Row label="Exigence des corrections">
          <select value={s.strictness} onChange={(e) => set({ strictness: e.target.value })} className={inp}>
            <option value="lenient">Souple</option><option value="balanced">Équilibrée</option><option value="strict">Stricte</option>
          </select>
        </Row>
        <Row label="Langue des explications">
          <select value={s.explain_lang} onChange={(e) => set({ explain_lang: e.target.value })} className={inp}><option value="fr">Français</option><option value="en">Anglais</option></select>
        </Row>
        <Row label="Thèmes (séparés par des virgules)"><input value={(s.themes || []).join(', ')} onChange={(e) => set({ themes: e.target.value.split(',').map((t) => t.trim()).filter(Boolean) })} className={inp} /></Row>
      </Card>

      <Card title="Voix du coach">
        <Row label="Voix"><select value={s.voice} onChange={(e) => set({ voice: e.target.value })} className={inp}>{ENGLISH_VOICES.map((v) => <option key={v}>{v}</option>)}</select></Row>
        <Row label={`Vitesse (${Number(s.speech_speed).toFixed(1)}×)`}><input type="range" min={0.6} max={1.4} step={0.1} value={s.speech_speed} onChange={(e) => set({ speech_speed: Number(e.target.value) })} /></Row>
      </Card>

      <Card title="Budget et confidentialité">
        <Row label="Budget IA quotidien (USD)"><input type="number" min={0.1} step={0.5} value={s.daily_budget_usd} onChange={(e) => set({ daily_budget_usd: Number(e.target.value) })} onBlur={() => save({ daily_budget_usd: s.daily_budget_usd })} className={inp} /></Row>
        <Toggle label="Conserver les conversations" checked={s.retain_conversations} onChange={(v) => set({ retain_conversations: v })} />
        <Row label="Conservation (jours)"><input type="number" min={1} max={3650} value={s.retention_days} onChange={(e) => set({ retention_days: Number(e.target.value) })} className={inp} /></Row>
        <p className="text-xs text-white/40">Les enregistrements audio ne sont jamais conservés : ils sont transcrits puis abandonnés.</p>
        <div className="flex gap-2 pt-1">
          <button onClick={() => purge('history')} className="flex-1 rounded-lg bg-white/10 py-2 text-xs">Supprimer l&apos;historique</button>
          <button onClick={() => purge('all')} className="flex-1 rounded-lg bg-rose-600/50 py-2 text-xs">Supprimer toutes mes données</button>
        </div>
      </Card>

      <Card title="Test d'accès OpenAI">
        <p className="text-xs text-white/50">Vérifie que vos modèles sont disponibles (coût inférieur à 0,01 $).</p>
        <button onClick={testModels} className="w-full rounded-lg bg-white/10 py-2 text-xs">Tester maintenant</button>
        {checks?.map((c) => (
          <div key={c.name} className="text-xs">{c.ok ? '✅' : '❌'} {c.name} <span className="text-white/40">({c.model})</span>{!c.ok && <div className="text-rose-300">{c.detail}</div>}</div>
        ))}
      </Card>

      <button onClick={() => save()} disabled={saving} className="sticky bottom-3 w-full rounded-2xl bg-indigo-600 py-3 font-semibold shadow-lg">{saving ? 'Enregistrement…' : 'Enregistrer'}</button>
      {message && <div className="text-center text-white/70">{message}</div>}
    </div>
  );
}

const MIX_FIELDS = [
  ['speaking', 'Expression orale'],
  ['listening', 'Compréhension orale'],
  ['writing', 'Expression écrite'],
  ['grammar', 'Grammaire et conjugaison'],
] as const;
const DEFAULT_MIX = { speaking: 50, listening: 30, writing: 10, grammar: 10 };

// Répartition cible, mesurée en durée de pratique effective (pas en nombre de sessions). La somme doit faire 100.
function MixEditor({ value, onChange }: { value?: typeof DEFAULT_MIX; onChange: (m: typeof DEFAULT_MIX) => void }) {
  const mix = value || DEFAULT_MIX;
  const sum = MIX_FIELDS.reduce((t, [k]) => t + (mix[k] || 0), 0);
  return (
    <div className="space-y-2 rounded-xl bg-white/5 p-2">
      <div className="text-white/70">Répartition de la pratique (temps effectif)</div>
      {MIX_FIELDS.map(([k, label]) => (
        <Row key={k} label={`${label} (%)`}>
          <input type="number" min={0} max={100} step={5} value={mix[k]} onChange={(e) => onChange({ ...mix, [k]: Math.max(0, Math.min(100, Math.round(Number(e.target.value) || 0))) })} className={inp} />
        </Row>
      ))}
      <div className={`flex items-center justify-between text-xs ${sum === 100 ? 'text-emerald-300' : 'text-rose-300'}`}>
        <span>Total : {sum} % {sum === 100 ? '' : '(doit faire 100)'}</span>
        <button type="button" onClick={() => onChange({ ...DEFAULT_MIX })} className="rounded bg-white/10 px-2 py-1 text-white/70">Valeurs par défaut</button>
      </div>
    </div>
  );
}

const inp = 'rounded-lg bg-white/10 px-2 py-1 text-sm';

// Le schéma serveur ne retient que les champs modifiables.
function stripMeta(body: S) {
  const { user_id, updated_at, created_at, last_notified_at, snoozed_until, ...rest } = body;  
  void user_id; void updated_at; void created_at; void last_notified_at; void snoozed_until;
  delete rest.keep_audio;
  return rest;
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return <div className="space-y-2 rounded-2xl border border-white/10 bg-white/5 p-4"><div className="font-semibold">{title}</div>{children}</div>;
}
function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="flex items-center justify-between gap-3"><span className="text-white/70">{label}</span>{children}</label>;
}
function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return <label className="flex items-center justify-between"><span className="text-white/70">{label}</span><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="h-5 w-5" /></label>;
}
