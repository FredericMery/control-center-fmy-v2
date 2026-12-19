import { NextRequest } from 'next/server';
import { badRequest, handle, readJson } from '@/lib/english/api';
import { getSettings, updateSettings } from '@/lib/english/settings';
import { modeDefaults } from '@/lib/english/scheduler';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  return handle(request, async (userId) => ({ settings: await getSettings(userId) }));
}

export async function PUT(request: NextRequest) {
  return handle(request, async (userId) => {
    const body = await readJson<Record<string, unknown>>(request);
    // Changer de mode applique sa fréquence par défaut, sauf si elle est précisée explicitement.
    if (body.mode && body.interval_minutes === undefined) {
      const defaults = modeDefaults(body.mode as 'intensive' | 'standard' | 'flexible');
      Object.assign(body, defaults);
    }
    try {
      return { settings: await updateSettings(userId, body) };
    } catch (error) {
      if (error instanceof Error && error.name === 'ZodError') badRequest('Paramètres invalides');
      throw error;
    }
  });
}
