import { NextRequest } from 'next/server';
import { handle } from '@/lib/english/api';
import { getSettings } from '@/lib/english/settings';
import { suggestNextExercise } from '@/lib/english/selectorData';

export const dynamic = 'force-dynamic';

// Exercice recommandé et sa justification. Lecture seule, aucun appel IA, aucune écriture.
export async function GET(request: NextRequest) {
  return handle(request, async (userId) => {
    const settings = await getSettings(userId);
    return { next: await suggestNextExercise(userId, settings) };
  });
}
