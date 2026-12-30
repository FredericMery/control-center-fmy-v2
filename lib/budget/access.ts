// Explicit budget owner; future administrators are not automatically included.
const BUDGET_OWNER_ID = '63efeb2d-6b5f-486d-8163-7485b26b9329';
export function isBudgetOwner(userId: string | null | undefined): boolean { return userId === BUDGET_OWNER_ID; }
