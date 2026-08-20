import { db, withTenant } from "@/lib/db";
import { ApiError, isExclusionViolation } from "@/lib/errors";
import { errorResponse, preflight, withCors } from "@/lib/http";
import { publicRouter } from "@/api/public-router";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ tenantSlug: string; path?: string[] }> };

async function handle(request: Request, context: Context): Promise<Response> {
  try {
    const { tenantSlug, path = [] } = await context.params;
    const tenant = await db().tenant.findUnique({
      where: { slug: tenantSlug },
      select: { id: true, publicBooking: true },
    });
    if (!tenant?.publicBooking) throw new ApiError(404, "not_found", "Tenant not found.");
    return withCors(request, await withTenant(tenant.id, (tx) => publicRouter(request, tx, tenant.id, tenantSlug, path)));
  } catch (error) {
    if (isExclusionViolation(error)) return withCors(request, errorResponse(new ApiError(409, "slot_conflict", "The requested slot was just reserved.")));
    return withCors(request, errorResponse(error));
  }
}

export const GET = handle;
export const POST = handle;
export const OPTIONS = (request: Request) => preflight(request);
