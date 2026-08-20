import "server-only";
import { db } from "./db";
import { sha256 } from "./crypto";
import { ApiError } from "./errors";

export async function enforceRateLimit(key: string, limit: number, windowSeconds: number): Promise<void> {
  const keyHash = sha256(key);
  const rows = await db().$queryRaw<{ count: number; reset_at: Date }[]>`
    INSERT INTO rate_limit_buckets (key_hash, count, reset_at)
    VALUES (${keyHash}, 1, now() + (${windowSeconds} * interval '1 second'))
    ON CONFLICT (key_hash) DO UPDATE SET
      count = CASE WHEN rate_limit_buckets.reset_at <= now() THEN 1 ELSE rate_limit_buckets.count + 1 END,
      reset_at = CASE
        WHEN rate_limit_buckets.reset_at <= now() THEN now() + (${windowSeconds} * interval '1 second')
        ELSE rate_limit_buckets.reset_at
      END
    RETURNING count, reset_at
  `;
  if ((rows[0]?.count ?? 0) > limit) {
    throw new ApiError(429, "rate_limited", "Too many requests.", { resetAt: rows[0]?.reset_at });
  }
}

export function clientAddress(request: Request): string {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
    ?? request.headers.get("x-real-ip")
    ?? "unknown";
}
