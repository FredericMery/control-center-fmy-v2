'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { getAuthHeaders } from '@/lib/auth/clientSession';
import { useI18n } from '@/components/providers/LanguageProvider';

type SubscriptionFeatures = {
  memory?: boolean;
  ai?: boolean;
};

export default function MemorePage() {
  const { t } = useI18n();
  const [loading, setLoading] = useState(true);
  const [canAccessAiBrain, setCanAccessAiBrain] = useState(false);

  useEffect(() => {
    const loadSubscription = async () => {
      try {
        const response = await fetch('/api/settings/subscription', {
          headers: await getAuthHeaders(false),
        });
        const json = await response.json();

        if (!response.ok) {
          setCanAccessAiBrain(false);
          return;
        }

        const features = (json?.subscription?.features || {}) as SubscriptionFeatures;
        setCanAccessAiBrain(Boolean(features.memory && features.ai));
      } catch {
        setCanAccessAiBrain(false);
      } finally {
        setLoading(false);
      }
    };

    loadSubscription();
  }, []);

  if (loading) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 p-6 text-white">
        <div className="mx-auto max-w-3xl rounded-xl border border-slate-700 bg-slate-900/60 p-6">
          {t('common.loading')}
        </div>
      </div>
    );
  }

  if (!canAccessAiBrain) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 p-6 text-white">
        <div className="mx-auto max-w-3xl rounded-xl border border-amber-400/40 bg-amber-500/10 p-6 space-y-3">
          <h1 className="text-2xl font-semibold">{t('memory.aiBrainLocked')}</h1>
          <p className="text-sm text-amber-100">
            {t('memory.accessRequired')}
          </p>
          <Link
            href="/dashboard/settings"
            className="inline-block rounded-md bg-white px-3 py-2 text-sm text-black"
          >
            {t('memory.goToSettings')}
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-emerald-950 p-6 text-white">
      <div className="mx-auto max-w-3xl">
        <div className="mb-8">
          <h1 className="text-3xl font-semibold">{t('memory.assistantTitle')}</h1>
          <p className="mt-2 text-sm text-slate-300">
            {t('memory.assistantSubtitle')}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3">
          {[
            {href:'scan',icon:'◎',title:'Scan intelligent',description:'Photographier',style:'border-cyan-300/40 bg-cyan-500/10 text-cyan-200'},
            {href:'assistant',icon:'✦',title:'Mon assistant',description:'Parler de mes mémoires',style:'border-violet-300/40 bg-violet-500/10 text-violet-200'},
            {href:'list',icon:'▤',title:t('memory.viewMemories'),description:'Consulter et retrouver',style:'border-emerald-300/40 bg-emerald-500/10 text-emerald-200'},
            {href:'quick-add',icon:'＋',title:t('memory.quickAdd.title'),description:'Créer une mémoire',style:'border-amber-300/40 bg-amber-500/10 text-amber-200'},
          ].map(card=><Link key={card.href} href={'/dashboard/memoire/'+card.href} className={'flex min-h-36 flex-col items-center justify-center gap-2 rounded-2xl border p-3 text-center transition hover:brightness-125 '+card.style}><span aria-hidden className="text-3xl">{card.icon}</span><h2 className="text-base font-semibold text-white">{card.title}</h2><p className="text-xs text-slate-300">{card.description}</p></Link>)}
        </div>
        <Link href="/dashboard/memoire/brain" className="mt-5 block text-center text-sm text-slate-400 underline">Recherche et relations avancées</Link>
      </div>
    </div>
  );
}

