import "server-only";
import { createRemoteJWKSet, jwtVerify } from "jose";
import type { MemberRole } from "@prisma/client";
import { db } from "./db";
import { ApiError } from "./errors";
import { serverEnv } from "./env";

let jwks: ReturnType<typeof createRemoteJWKSet> | undefined;

export interface AuthIdentity {
  authId: string;
  email: string | null;
}

export async function requireIdentity(request: Request): Promise<AuthIdentity> {
  const value = request.headers.get("authorization");
  if (!value?.startsWith("Bearer ")) throw new ApiError(401, "unauthorized", "A bearer token is required.");
  const env = serverEnv();
  jwks ??= createRemoteJWKSet(new URL("/auth/v1/.well-known/jwks.json", env.SUPABASE_URL));
  try {
    const result = await jwtVerify(value.slice(7), jwks, {
      issuer: `${env.SUPABASE_URL.replace(/\/$/, "")}/auth/v1`,
      audience: env.SUPABASE_JWT_AUDIENCE,
    });
    if (!result.payload.sub) throw new Error("missing_sub");
    return {
      authId: result.payload.sub,
      email: typeof result.payload.email === "string" ? result.payload.email.trim().toLowerCase() : null,
    };
  } catch {
    throw new ApiError(401, "unauthorized", "The bearer token is invalid or expired.");
  }
}

const rank: Record<MemberRole, number> = { staff: 1, manager: 2, owner: 3 };

export async function requireMembership(
  request: Request,
  tenantId: string,
  minimum: MemberRole = "staff",
): Promise<{ authId: string; role: MemberRole }> {
  const identity = await requireIdentity(request);
  const membership = await db().membership.findUnique({
    where: { tenantId_authId: { tenantId, authId: identity.authId } },
    select: { role: true, isActive: true },
  });
  if (!membership?.isActive || rank[membership.role] < rank[minimum]) {
    throw new ApiError(403, "forbidden", "This account cannot access the requested tenant operation.");
  }
  return { authId: identity.authId, role: membership.role };
}
