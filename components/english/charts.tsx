'use client';

// Graphiques SVG légers (sans dépendance), lisibles sur iPhone : viewBox responsive.
type Point = { label: string; value: number | null };

export function BarChart({ data, unit = '$', color = '#818cf8' }: { data: Point[]; unit?: string; color?: string }) {
  if (!data.length) return <Empty />;
  const max = Math.max(...data.map((d) => d.value || 0), 0.0001);
  const w = 320, h = 120, bw = w / data.length;
  return (
    <svg viewBox={`0 0 ${w} ${h + 18}`} className="w-full" role="img">
      {data.map((d, i) => {
        const bh = ((d.value || 0) / max) * h;
        return (
          <g key={d.label + i}>
            <rect x={i * bw + 1} y={h - bh} width={Math.max(bw - 2, 1)} height={bh} rx={2} fill={color} />
            {data.length <= 16 || i % Math.ceil(data.length / 8) === 0 ? <text x={i * bw + bw / 2} y={h + 12} textAnchor="middle" fontSize="8" fill="#ffffff80">{d.label.slice(5)}</text> : null}
          </g>
        );
      })}
      <text x={2} y={9} fontSize="8" fill="#ffffff90">{max.toFixed(2)} {unit}</text>
    </svg>
  );
}

export type Series = { name: string; color: string; points: Point[]; dashed?: boolean };
export function LineChart({ series, refLine, unit = '$' }: { series: Series[]; refLine?: { value: number; label: string; color: string }[]; unit?: string }) {
  const n = Math.max(...series.map((s) => s.points.length), 0);
  if (!n) return <Empty />;
  const vals = series.flatMap((s) => s.points.map((p) => p.value ?? 0)).concat((refLine || []).map((r) => r.value));
  const max = Math.max(...vals, 0.0001);
  const w = 320, h = 120;
  const x = (i: number) => (n === 1 ? w / 2 : (i / (n - 1)) * w);
  const y = (v: number) => h - (v / max) * h;
  const labels = series[0]?.points || [];
  return (
    <div>
      <svg viewBox={`0 0 ${w} ${h + 18}`} className="w-full" role="img">
        {(refLine || []).map((r) => (
          <g key={r.label}>
            <line x1={0} x2={w} y1={y(r.value)} y2={y(r.value)} stroke={r.color} strokeDasharray="4 3" strokeWidth={1} />
            <text x={w - 2} y={y(r.value) - 2} textAnchor="end" fontSize="8" fill={r.color}>{r.label}</text>
          </g>
        ))}
        {series.map((s) => {
          const segs = s.points.map((p, i) => (p.value == null ? null : `${x(i).toFixed(1)},${y(p.value).toFixed(1)}`)).filter(Boolean);
          return segs.length ? <polyline key={s.name} points={segs.join(' ')} fill="none" stroke={s.color} strokeWidth={2} strokeDasharray={s.dashed ? '4 3' : undefined} strokeLinejoin="round" /> : null;
        })}
        {labels.map((p, i) => (i === 0 || i === n - 1 || i % Math.ceil(n / 6) === 0 ? <text key={i} x={x(i)} y={h + 12} textAnchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'} fontSize="8" fill="#ffffff80">{p.label.slice(5)}</text> : null))}
        <text x={2} y={9} fontSize="8" fill="#ffffff90">{max.toFixed(2)} {unit}</text>
      </svg>
      <div className="mt-1 flex flex-wrap gap-3 text-[11px] text-white/60">
        {series.map((s) => (
          <span key={s.name}><span className="mr-1 inline-block h-2 w-2 rounded-full" style={{ background: s.color }} />{s.name}</span>
        ))}
      </div>
    </div>
  );
}

export function HBars({ data, unit = '$' }: { data: Record<string, number>; unit?: string }) {
  const entries = Object.entries(data).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  if (!entries.length) return <Empty />;
  const total = entries.reduce((t, [, v]) => t + v, 0);
  return (
    <div className="space-y-1.5">
      {entries.map(([k, v]) => (
        <div key={k}>
          <div className="flex justify-between text-xs"><span className="truncate pr-2">{k}</span><span className="text-white/60">{v.toFixed(3)} {unit} · {Math.round((v / total) * 100)} %</span></div>
          <div className="h-2 rounded-full bg-white/10"><div className="h-2 rounded-full bg-indigo-400" style={{ width: `${(v / total) * 100}%` }} /></div>
        </div>
      ))}
    </div>
  );
}

function Empty() {
  return <div className="py-6 text-center text-xs text-white/40">Pas encore de données.</div>;
}
