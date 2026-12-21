import { MODE_INFO, type InteractionMode } from '@/lib/english/interactionMode';

const STYLES: Record<InteractionMode, string> = {
  natural: 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200',
  guided: 'border-sky-400/40 bg-sky-500/15 text-sky-200',
};

// Tag compact identifiant le mode d'interaction : intitulé + mention + icône (pas seulement une couleur).
export default function ModeBadge({ mode, compact = false, className = '' }: { mode: InteractionMode; compact?: boolean; className?: string }) {
  const info = MODE_INFO[mode];
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium leading-5 whitespace-nowrap ${STYLES[mode]} ${className}`}>
      <span aria-hidden>{info.icon}</span>
      <span>{info.tag}</span>
      {!compact && <span className="opacity-70">· {info.sub}</span>}
    </span>
  );
}
