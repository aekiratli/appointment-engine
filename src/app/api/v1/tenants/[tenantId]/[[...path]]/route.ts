import { requireMembership } from "@/lib/auth";
import { withTenant } from "@/lib/db";
import { errorResponse, preflight, withCors } from "@/lib/http";
import { isExclusionViolation, ApiError } from "@/lib/errors";
import { managementRouter } from "@/api/management-router";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ tenantId: string; path?: string[] }> };

async function handle(request: Request, context: Context): Promise<Response> {
  try {
    const { tenantId, path = [] } = await context.params;
    const membership = await requireMembership(request, tenantId);
    return withCors(request, await withTenant(tenantId, (tx) => managementRouter(
      request,
      tx,
      tenantId,
      membership.role,
      membership.authId,
      path,
    )));
  } catch (error) {
    if (isExclusionViolation(error)) return withCors(request, errorResponse(new ApiError(409, "slot_conflict", "The requested slot was just reserved.")));
    return withCors(request, errorResponse(error));
  }
}

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const PATCH = handle;
export const DELETE = handle;
export const OPTIONS = (request: Request) => preflight(request);
