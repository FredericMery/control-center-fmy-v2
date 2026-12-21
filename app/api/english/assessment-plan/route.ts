import { NextRequest } from 'next/server';
import { handle } from '@/lib/english/api';
import { getBudgetState } from '@/lib/english/budgetV2';
import { CLOSE_ENVELOPE_USD, realtimeBudget } from '@/lib/english/budgetMath';
import { realtimeModelForKind } from '@/lib/english/config';
import { planAssessment } from '@/lib/english/assessmentPlan';

export const dynamic = 'force-dynamic';

// Lecture seule : aucun appel IA, aucune réservation.
export async function GET(request: NextRequest) {
  return handle(request, async (userId) => {
    const state = await getBudgetState(userId);
    const model = realtimeModelForKind('assessment');
    const rate = realtimeBudget(model, 1).amountUsd / 2;
    const plan = planAssessment({
      ratePerMinute: rate,
      closeUsd: CLOSE_ENVELOPE_USD,
      remainingDaily: Number(state?.remaining_daily ?? 0),
      remainingProgram: state?.program_enforced ? Number(state?.remaining_program ?? 0) : null,
    });
    return {
      ...plan,
      budget: state ? { remainingDaily: state.remaining_daily, dailyBudget: state.daily_budget, spentToday: state.spent_today, reserved: state.reserved_active } : null,
    };
  });
}
