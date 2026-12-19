'use client';

import { use } from 'react';
import CoachSession from '@/components/english/CoachSession';

// Ouverture depuis une notification : la session démarre ou reprend directement.
export default function SessionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <CoachSession sessionId={id} />;
}
