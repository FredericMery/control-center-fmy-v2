import { NextRequest } from 'next/server';
import { handle } from '@/lib/english/api';
import { getDashboard } from '@/lib/english/stats';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  return handle(request, (userId) => getDashboard(userId));
}
