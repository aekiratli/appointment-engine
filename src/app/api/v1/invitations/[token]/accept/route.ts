import { requireIdentity } from "@/lib/auth";
import { acceptInvitation } from "@/domain/memberships";
import { errorResponse, ok, preflight, withCors } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ token: string }> };

export async function POST(request: Request, context: Context): Promise<Response> {
  try {
    const identity = await requireIdentity(request);
    const { token } = await context.params;
    return withCors(request, ok(await acceptInvitation(token, identity)));
  } catch (error) {
    return withCors(request, errorResponse(error));
  }
}

export const OPTIONS = (request: Request) => preflight(request);
