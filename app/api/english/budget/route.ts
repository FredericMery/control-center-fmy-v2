import { NextRequest } from 'next/server';
import { badRequest, handle, readJson } from '@/lib/english/api';
import { getBudgetCenter, updateBudgetLimits } from '@/lib/english/budgetCenter';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const p = request.nextUrl.searchParams;
  return handle(request, (userId) => getBudgetCenter(userId, { range: p.get('range') || undefined, from: p.get('from') || undefined, to: p.get('to') || undefined, day: p.get('day') || undefined }));
}

// Modification explicite uniquement : jamais de changement automatique des plafonds.
export async function PUT(request: NextRequest) {
  return handle(request, async (userId) => {
    const body = await readJson<Record<string, unknown>>(request);
    if (body.confirm !== true) badRequest('Confirmation explicite requise');
    const res = await updateBudgetLimits(userId, body);
    if (!res.ok) badRequest(res.error);
    return res;
  });
}
