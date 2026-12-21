'use client';

import { ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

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

export default function EnglishLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return (
    <div className="mx-auto w-full max-w-3xl px-3 pb-24 pt-4 text-white">
      <div className="mb-1 flex items-center gap-2">
        <Link href="/dashboard" className="text-sm text-white/50">← Accueil</Link>
        <h1 className="ml-1 text-lg font-bold">English Coach</h1>
      </div>
      <nav className="-mx-3 mb-4 flex gap-2 overflow-x-auto px-3 pb-2" aria-label="English Coach">
        {TABS.map((tab) => {
          const active = tab.href === '/dashboard/english' ? pathname === tab.href : pathname.startsWith(tab.href);
          return (
            <Link
              key={tab.href}
              href={tab.href}
              className={`shrink-0 rounded-full border px-3 py-1.5 text-sm whitespace-nowrap ${active ? 'border-indigo-400/60 bg-indigo-600/40' : 'border-white/10 bg-white/5 text-white/70'}`}
            >
              <span className="mr-1">{tab.icon}</span>
              {tab.label}
            </Link>
          );
        })}
      </nav>
      {children}
    </div>
  );
}
