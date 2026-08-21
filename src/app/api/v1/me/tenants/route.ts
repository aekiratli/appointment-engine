import { requireIdentity } from "@/lib/auth";
import { db } from "@/lib/db";
import { errorResponse, ok, preflight, withCors } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    const identity = await requireIdentity(request);
    const memberships = await db().membership.findMany({
      where: { authId: identity.authId, isActive: true },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        role: true,
        email: true,
        tenant: {
          select: { id: true, name: true, slug: true, timezone: true, currency: true, publicBooking: true },
        },
      },
    });
    return withCors(request, ok(memberships));
  } catch (error) {
    return withCors(request, errorResponse(error));
  }
}

export const OPTIONS = (request: Request) => preflight(request);
