'use client';

import { ReactNode, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import './english-theme.css';

const BASE = '/dashboard/english';

const TABS = [
  { href: '/dashboard/english', label: "Aujourd'hui", icon: '🏠' },
  { href: '/dashboard/english/coach', label: 'Mon coach IA', icon: '🎙️' },
  { href: '/dashboard/english/scenarios', label: 'Mises en situation', icon: '🎭' },
  { href: '/dashboard/english/quiz', label: 'Quiz', icon: '🎯' },
  { href: '/dashboard/english/vocabulary', label: 'Mon vocabulaire', icon: '📖' },
  { href: '/dashboard/english/conjugation', label: 'Ma conjugaison', icon: '🔤' },
  { href: '/dashboard/english/mistakes', label: 'Mes erreurs', icon: '✏️' },
  { href: '/dashboard/english/history', label: 'Mes bilans', icon: '🧾' },
  { href: '/dashboard/english/program', label: 'Mon programme', icon: '🗓️' },
  { href: '/dashboard/english/progress', label: 'Ma progression', icon: '📈' },
  { href: '/dashboard/english/budget', label: 'Budget', icon: '💶' },
  { href: '/dashboard/english/context', label: 'Mon univers pro', icon: '💼' },
  { href: '/dashboard/english/settings', label: 'Paramètres', icon: '⚙️' },
];

// Entrées déjà présentes dans la barre du bas : elles ne sont pas répétées dans « Plus ».
const MAIN_HREFS = ['/dashboard/english', '/dashboard/english/coach', '/dashboard/english/progress'];

const svgProps = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', className: 'h-6 w-6', 'aria-hidden': true } as const;
const ICONS = {
  today: (
    <svg {...svgProps}><path d="M3 11l9-8 9 8v9a1 1 0 01-1 1h-5v-6H9v6H4a1 1 0 01-1-1z" /></svg>
  ),
  coach: (
    <svg {...svgProps}><rect x="9" y="3" width="6" height="12" rx="3" /><path d="M5 11a7 7 0 0014 0M12 18v3" /></svg>
  ),
  progress: (
    <svg {...svgProps}><path d="M3 17l6-6 4 4 8-8M15 7h6v6" /></svg>
  ),
  more: (
    <svg {...svgProps} fill="currentColor" stroke="none"><circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" /></svg>
  ),
};

export default function EnglishLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [moreOpen, setMoreOpen] = useState(false);

  const isActive = (href: string) => (href === BASE ? pathname === href : pathname.startsWith(href));
  const section: 'today' | 'coach' | 'progress' | 'more' =
    pathname === BASE ? 'today'
      : pathname.startsWith(`${BASE}/coach`) || pathname.startsWith(`${BASE}/session`) || pathname.startsWith(`${BASE}/scenarios`) || pathname.startsWith(`${BASE}/assessment`) ? 'coach'
        : pathname.startsWith(`${BASE}/progress`) ? 'progress'
          : 'more';
  // Pendant une conversation vocale, la barre du bas est masquée pour laisser toute la place au coach.
  const immersive = pathname.startsWith(`${BASE}/coach`) || pathname.startsWith(`${BASE}/session`);
  const moreTabs = TABS.filter((t) => !MAIN_HREFS.includes(t.href));

  const bottomItems = [
    { key: 'today' as const, label: "Aujourd'hui", href: BASE, icon: ICONS.today },
    { key: 'coach' as const, label: 'Coach', href: `${BASE}/coach`, icon: ICONS.coach },
    { key: 'progress' as const, label: 'Progression', href: `${BASE}/progress`, icon: ICONS.progress },
  ];

  return (
    <div className="ec">
      <div className="ec-shell mx-auto flex w-full max-w-6xl gap-8 px-3 pt-4 text-white md:px-6">
        <aside className="ec-side hidden w-56 shrink-0 md:block">
          <div className="sticky top-20">
            <div className="mb-4 px-3 text-lg font-bold tracking-tight">English Coach</div>
            <nav className="flex flex-col gap-0.5" aria-label="English Coach">
              {TABS.map((tab) => (
                <Link key={tab.href} href={tab.href} className={`ec-side-link ${isActive(tab.href) ? 'ec-side-link-on' : ''}`}>
                  <span aria-hidden>{tab.icon}</span>
                  {tab.label}
                </Link>
              ))}
            </nav>
            <Link href="/dashboard" className="mt-4 block px-3 text-sm text-white/50">← Accueil</Link>
          </div>
        </aside>

        <div className="min-w-0 flex-1 md:max-w-3xl">
          <div className={`ec-top mb-2 items-center gap-2 md:hidden ${immersive ? 'hidden' : 'flex'}`}>
            <Link href="/dashboard" className="text-sm text-white/50">‹ Accueil</Link>
            <h1 className="ml-1 text-lg font-bold tracking-tight">English Coach</h1>
          </div>
          <div className={immersive ? 'pb-6 md:pb-10' : 'pb-28 md:pb-10'}>{children}</div>
        </div>
      </div>

      {!immersive && (
        <nav className="ec-tabbar md:hidden" aria-label="English Coach">
          {bottomItems.map((item) => (
            <Link key={item.key} href={item.href} onClick={() => setMoreOpen(false)} className={`ec-tab ${!moreOpen && section === item.key ? 'ec-tab-on' : ''}`}>
              {item.icon}
              <span>{item.label}</span>
            </Link>
          ))}
          <button type="button" onClick={() => setMoreOpen((v) => !v)} aria-expanded={moreOpen} className={`ec-tab ${moreOpen || section === 'more' ? 'ec-tab-on' : ''}`}>
            {ICONS.more}
            <span>Plus</span>
          </button>
        </nav>
      )}

      {moreOpen && !immersive && (
        <div className="ec-sheet-backdrop md:hidden" onClick={() => setMoreOpen(false)}>
          <div className="ec-sheet" role="dialog" aria-label="Plus" onClick={(e) => e.stopPropagation()}>
            <div className="ec-grab" />
            <div className="mb-2 text-xl font-bold tracking-tight">Plus</div>
            <div className="ec-sheet-list">
              {moreTabs.map((tab) => (
                <Link key={tab.href} href={tab.href} onClick={() => setMoreOpen(false)} className={`ec-sheet-item ${isActive(tab.href) ? 'ec-sheet-item-on' : ''}`}>
                  <span className="ec-sheet-ico" aria-hidden>{tab.icon}</span>
                  <span className="flex-1">{tab.label}</span>
                  <span className="text-white/30" aria-hidden>›</span>
                </Link>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
