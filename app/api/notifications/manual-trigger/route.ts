import { NextRequest } from "next/server";
import { GET as checkOverdue } from "../check-overdue/route";

// Même logique, contrôle d'accès et dédoublonnage que le contrôle des échéances.
export async function GET(req: NextRequest) {
  return checkOverdue(req);
}
