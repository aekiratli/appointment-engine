import { ok } from "@/lib/http";

export const dynamic = "force-dynamic";

export function GET(): Response {
  return ok({ status: "live", timestamp: new Date().toISOString() });
}
