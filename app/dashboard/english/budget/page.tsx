'use client';

import { useCallback, useEffect, useState } from 'react';
import { eapi } from '@/components/english/client';
import { BarChart, HBars, LineChart } from '@/components/english/charts';

type Day = { date: string; sessions: number; conversations: number; quizzes: number; learningSec: number; voiceSec: number; costConversation: number; costOther: number; cost: number; costPerMin: number | null; cumulative: number };
type Detail = { id: string | null; kind: string; title: string; durationSec: number; speakingSec: number; costs: Record<string, number>; total: number };
type Report = {
  range: { key: string; from: string; to: string };
  v2Available: boolean;
  totals: { today: number; yesterday: number; program: number | null; sinceFirstUse: number; firstUse: string | null };
  limits: { daily: number; program: number; target: number; alertPct: number; enforced: boolean };
  reservedActive: number;
  availableDaily: number;
  availableProgram: number | null;
  projection: { elapsedDays: number; daysLeft: number; projectedUsd: number; avgRemainingPerDay: number | null; pctOfBudget: number; pctOfTarget: number } | null;
  unit: Record<string, number | null>;
  history: Day[];
  byGroup: Record<string, number>;
  byModel: Record<string, number>;
  curve: { date: string; cumulative: number | null; projected: number | null }[];
  quality: { unlinkedCostUsd: number; legacyRows: number; suspectSessions: { id: string; kind: string; durationSec: number; costUsd: number }[]; note: string };
  billed: { period_start: string; period_end: string; billed_usd: number; note?: string | null }[];
  detail: Detail[] | null;
};

const FILTERS: [string, string][] = [['today', "Aujourd'hui"], ['yesterday', 'Hier'], ['7d', '7 jours'], ['15d', '15 jours'], ['30d', '30 jours'], ['program', 'Programme'], ['custom', 'Période']];
const usd = (n: number | null | undefined, d = 2) => (n == null ? '—' : `${n.toFixed(d)} $`);
const mins = (sec: number) => `${Math.round(sec / 60)} min`;

function Card({ title, children, tone }: { title: string; children: React.ReactNode; tone?: string }) {
  return (
    <div className={`rounded-xl border p-3 ${tone || 'border-white/10 bg-white/5'}`}>
      <div className="text-[11px] uppercase tracking-wide text-white/50">{title}</div>
      <div className="mt-0.5 text-lg font-semibold">{children}</div>
    </div>
  );
}

export default function BudgetPage() {
  const [range, setRange] = useState('7d');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [day, setDay] = useState<string | null>(null);
  const [data, setData] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ daily: '', program: '', target: '', alert: '', enforced: false });
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const q = new URLSearchParams({ range });
      if (range === 'custom' && from) q.set('from', from);
      if (range === 'custom' && to) q.set('to', to);
      if (day) q.set('day', day);
      setData(await eapi<Report>(`budget?${q}`));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur de chargement');
    }
  }, [range, from, to, day]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  function openEdit() {
    if (!data) return;
    setForm({ daily: String(data.limits.daily), program: String(data.limits.program), target: String(data.limits.target), alert: String(data.limits.alertPct), enforced: data.limits.enforced });
    setEditing(true);
  }

  async function save() {
    if (!data) return;
    const activating = form.enforced && !data.limits.enforced;
    if (activating && !window.confirm('Activer le plafond global ? Les opérations payantes seront refusées dès que le budget du programme sera atteint.')) return;
    try {
      await eapi('budget', { method: 'PUT', body: { confirm: true, daily_budget_usd: Number(form.daily), program_budget_usd: Number(form.program), program_budget_target_usd: Number(form.target), program_alert_pct: Number(form.alert), program_budget_enforced: form.enforced } });
      setNotice('Paramètres budgétaires enregistrés.');
      setEditing(false);
      void load();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Enregistrement impossible');
    }
  }

  if (error) return <div className="rounded-xl bg-rose-500/15 p-4 text-sm">{error}</div>;
  if (!data) return <div className="animate-pulse text-white/50">Chargement…</div>;

  const p = data.projection;
  const overTarget = p ? p.projectedUsd > data.limits.target : false;
  const history = data.history;
  const perMin = history.map((d) => ({ label: d.date, value: d.costPerMin }));

  return (
    <div className="space-y-4">
      <p className="text-xs text-white/50">Calculs en lecture seule, sans aucun appel IA. Une réservation est un montant bloqué temporairement, pas une dépense.</p>
      {!data.v2Available ? <div className="rounded-xl bg-amber-500/15 p-3 text-xs">Contrôle budgétaire v2 indisponible : réservations non affichées.</div> : null}
      {notice ? <div className="rounded-xl bg-indigo-500/15 p-3 text-sm">{notice}</div> : null}

      <div className="grid grid-cols-2 gap-2">
        <Card title="Aujourd'hui">{usd(data.totals.today)}<span className="text-xs text-white/50"> / {usd(data.limits.daily)}</span></Card>
        <Card title="Hier">{usd(data.totals.yesterday)}</Card>
        <Card title="Depuis le début du programme">{usd(data.totals.program)}</Card>
        <Card title="Depuis la 1re utilisation">{usd(data.totals.sinceFirstUse)}</Card>
        <Card title="Disponible aujourd'hui">{usd(data.availableDaily)}</Card>
        <Card title="Disponible programme">{usd(data.availableProgram)}{!data.limits.enforced ? <span className="block text-[10px] font-normal text-white/40">plafond global non appliqué</span> : null}</Card>
        <Card title="Réservé (provisoire)">{usd(data.reservedActive)}</Card>
        <Card title="% du budget consommé">{p ? `${p.pctOfBudget} %` : '—'}<span className="block text-[10px] font-normal text-white/40">{p ? `${p.pctOfTarget} % de l'objectif ${data.limits.target} $` : ''}</span></Card>
        <Card title="Jours restants">{p ? p.daysLeft : '—'}</Card>
        <Card title="Moyenne dispo / jour restant">{usd(p?.avgRemainingPerDay)}</Card>
        <Card title="Projection fin de programme" tone={overTarget ? 'border-amber-400/40 bg-amber-500/10' : undefined}>{p ? usd(p.projectedUsd) : '—'}<span className="block text-[10px] font-normal text-white/40">objectif {data.limits.target} $ · plafond {data.limits.program} $</span></Card>
        <Card title="Seuil d'alerte">{data.limits.alertPct} %</Card>
      </div>

      <section className="rounded-xl border border-white/10 bg-white/5 p-3">
        <h2 className="mb-2 text-sm font-semibold">Coûts unitaires (moyennes pondérées)</h2>
        <ul className="space-y-1 text-sm">
          <li>Minute de conversation vocale : <b>{usd(data.unit.voiceMinute, 4)}</b> <span className="text-white/40">({data.unit.voiceMinutesObserved} min observées)</span></li>
          <li>Conversation : <b>{usd(data.unit.conversation, 3)}</b></li>
          <li>Session pédagogique : <b>{usd(data.unit.session, 3)}</b></li>
          <li>Bilan : <b>{usd(data.unit.bilan, 4)}</b></li>
          <li>Quiz : <b>{usd(data.unit.quiz, 4)}</b></li>
          <li>Transcription : <b>{usd(data.unit.transcription, 4)}</b></li>
          <li>Lecture audio : <b>{usd(data.unit.audio, 4)}</b></li>
          <li>Journée d&apos;apprentissage : <b>{usd(data.unit.learningDay)}</b></li>
          <li>Minute pédagogique effective ({data.unit.effectiveMinutes} min) : <b>{usd(data.unit.effectiveMinute, 4)}</b></li>
        </ul>
        <p className="mt-2 text-[11px] text-white/40">La durée d&apos;une session vocale approxime la connexion réelle ; le temps pédagogique effectif est la durée de l&apos;ensemble des séances terminées.</p>
      </section>

      <div className="flex gap-2 overflow-x-auto pb-1">
        {FILTERS.map(([k, l]) => (
          <button key={k} onClick={() => { setRange(k); setDay(null); }} className={`shrink-0 rounded-full border px-3 py-1 text-xs ${range === k ? 'border-indigo-400/60 bg-indigo-600/40' : 'border-white/10 bg-white/5 text-white/70'}`}>{l}</button>
        ))}
      </div>
      {range === 'custom' ? (
        <div className="flex gap-2 text-sm">
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="rounded bg-white/10 p-1" />
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="rounded bg-white/10 p-1" />
        </div>
      ) : null}
      <div className="text-xs text-white/40">Période : {data.range.from} → {data.range.to}</div>

      <section className="rounded-xl border border-white/10 bg-white/5 p-3">
        <h2 className="mb-2 text-sm font-semibold">Dépenses jour par jour</h2>
        <BarChart data={history.map((d) => ({ label: d.date, value: d.cost }))} />
        <h2 className="mb-2 mt-4 text-sm font-semibold">Coût par minute</h2>
        <LineChart series={[{ name: '$ / min', color: '#34d399', points: perMin }]} />
        <h2 className="mb-2 mt-4 text-sm font-semibold">Cumul et projection du programme</h2>
        <LineChart
          series={[{ name: 'Cumul réel', color: '#818cf8', points: data.curve.map((c) => ({ label: c.date, value: c.cumulative })) }, { name: 'Projection', color: '#fbbf24', dashed: true, points: data.curve.map((c) => ({ label: c.date, value: c.projected })) }]}
          refLine={[{ value: data.limits.target, label: `objectif ${data.limits.target}`, color: '#34d399' }, { value: data.limits.program, label: `plafond ${data.limits.program}`, color: '#f87171' }]}
        />
        <h2 className="mb-2 mt-4 text-sm font-semibold">Temps d&apos;apprentissage et dépense (par jour)</h2>
        <LineChart series={[{ name: 'Minutes', color: '#60a5fa', points: history.map((d) => ({ label: d.date, value: Math.round(d.learningSec / 60) })) }, { name: 'Dépense ($ × 10)', color: '#f472b6', points: history.map((d) => ({ label: d.date, value: d.cost * 10 })) }]} unit="" />
        <h2 className="mb-2 mt-4 text-sm font-semibold">Par fonctionnalité</h2>
        <HBars data={data.byGroup} />
        <h2 className="mb-2 mt-4 text-sm font-semibold">Par modèle OpenAI</h2>
        <HBars data={data.byModel} />
      </section>

      <section className="rounded-xl border border-white/10 bg-white/5 p-3">
        <h2 className="mb-2 text-sm font-semibold">Historique quotidien</h2>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-xs">
            <thead className="text-white/50"><tr><th className="py-1">Date</th><th>Sess.</th><th>Conv.</th><th>Quiz</th><th>Durée</th><th>Vocal</th><th>$ conv.</th><th>$ autres</th><th>Total</th><th>$/min</th><th>Cumul</th></tr></thead>
            <tbody>
              {[...history].reverse().map((d) => (
                <tr key={d.date} onClick={() => setDay(day === d.date ? null : d.date)} className="cursor-pointer border-t border-white/10 hover:bg-white/5">
                  <td className="py-1.5">{d.date.slice(5)}</td><td>{d.sessions}</td><td>{d.conversations}</td><td>{d.quizzes}</td><td>{mins(d.learningSec)}</td><td>{mins(d.voiceSec)}</td>
                  <td>{d.costConversation.toFixed(3)}</td><td>{d.costOther.toFixed(3)}</td><td className="font-semibold">{d.cost.toFixed(3)}</td><td>{d.costPerMin?.toFixed(3) ?? '—'}</td><td>{d.cumulative.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {day ? (
          <div className="mt-3 rounded-lg bg-black/20 p-2 text-xs">
            <div className="mb-1 font-semibold">Détail du {day}</div>
            {(data.detail || []).map((s, i) => (
              <div key={(s.id || 'none') + i} className="border-t border-white/10 py-1.5">
                <div className="flex justify-between"><span>{s.title} <span className="text-white/40">({s.kind}, {mins(s.durationSec)})</span></span><b>{s.total.toFixed(4)} $</b></div>
                <div className="text-white/50">{Object.entries(s.costs).map(([k, v]) => `${k} ${v.toFixed(4)}`).join(' · ')}</div>
              </div>
            ))}
            {!data.detail?.length ? <div className="text-white/50">Aucune dépense ce jour-là.</div> : null}
          </div>
        ) : <p className="mt-2 text-[11px] text-white/40">Touchez une journée pour voir le détail par session.</p>}
      </section>

      <section className="rounded-xl border border-white/10 bg-white/5 p-3 text-xs">
        <h2 className="mb-1 text-sm font-semibold">Fiabilité des données</h2>
        <ul className="list-disc space-y-1 pl-4 text-white/70">
          <li>Dépenses = coûts mesurés (usages OpenAI) + estimés. Les réservations et les montants facturés ne sont jamais additionnés.</li>
          <li>Coûts non rattachés à une session : {usd(data.quality.unlinkedCostUsd, 4)} · lignes historiques de nature inconnue : {data.quality.legacyRows}.</li>
          {data.quality.suspectSessions.length ? <li className="text-amber-300">{data.quality.suspectSessions.length} session(s) vocale(s) avec un coût anormalement bas (mesure possiblement incomplète) : à comparer à la facture OpenAI.</li> : null}
          <li>Facturation OpenAI rapprochée : {data.billed.length ? data.billed.map((b) => `${b.period_start}→${b.period_end} ${b.billed_usd.toFixed(2)} $`).join(' ; ') : 'aucun rapprochement enregistré.'}</li>
        </ul>
      </section>

      <section className="rounded-xl border border-white/10 bg-white/5 p-3">
        <div className="flex items-center justify-between"><h2 className="text-sm font-semibold">Gestion du budget</h2>{!editing ? <button onClick={openEdit} className="rounded-full bg-white/10 px-3 py-1 text-xs">Modifier</button> : null}</div>
        {!editing ? (
          <ul className="mt-2 space-y-1 text-sm text-white/80">
            <li>Plafond quotidien : {usd(data.limits.daily)}</li>
            <li>Budget global du programme : {usd(data.limits.program)}</li>
            <li>Objectif de dépense : {usd(data.limits.target)}</li>
            <li>Seuil d&apos;alerte : {data.limits.alertPct} %</li>
            <li>Plafond global : {data.limits.enforced ? 'activé' : 'non activé'}</li>
          </ul>
        ) : (
          <div className="mt-2 space-y-2 text-sm">
            {([['daily', 'Plafond quotidien ($)'], ['program', 'Budget global ($)'], ['target', 'Objectif ($)'], ['alert', "Seuil d'alerte (%)"]] as const).map(([k, l]) => (
              <label key={k} className="flex items-center justify-between gap-2"><span>{l}</span><input inputMode="decimal" value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} className="w-24 rounded bg-white/10 p-1 text-right" /></label>
            ))}
            <label className="flex items-center justify-between gap-2"><span>Appliquer le plafond global</span><input type="checkbox" checked={form.enforced} onChange={(e) => setForm({ ...form, enforced: e.target.checked })} /></label>
            <div className="flex gap-2"><button onClick={save} className="rounded-full bg-indigo-600 px-4 py-1.5">Enregistrer</button><button onClick={() => setEditing(false)} className="rounded-full bg-white/10 px-4 py-1.5">Annuler</button></div>
            <p className="text-[11px] text-white/40">Aucune modification automatique : seules vos valeurs explicites sont enregistrées.</p>
          </div>
        )}
      </section>
    </div>
  );
}
