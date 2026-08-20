import { db } from "@/lib/db";
import { ok } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  try {
    await db().$queryRaw`SELECT 1`;
    return ok({ status: "ready", timestamp: new Date().toISOString() });
  } catch (error) {
    console.error("readiness_failed", error);
    return Response.json({ error: { code: "not_ready", message: "Database is unavailable." } }, { status: 503 });
  }
}
