import { NextRequest } from 'next/server';
import { handle } from '@/lib/english/api';
import { getDailyReport } from '@/lib/english/stats';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(request: NextRequest) {
  return handle(request, (userId) => getDailyReport(userId, { refresh: request.nextUrl.searchParams.get('refresh') === '1' }));
}
