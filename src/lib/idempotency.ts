import "server-only";
import { Prisma } from "@prisma/client";
import type { TenantTx } from "./db";
import { sha256 } from "./crypto";
import { ApiError } from "./errors";

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, child]) => `${JSON.stringify(key)}:${canonical(child)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

export async function withIdempotency<T>(
  tx: TenantTx,
  tenantId: string,
  endpoint: string,
  key: string,
  requestBody: unknown,
  work: () => Promise<T>,
  options?: { persistedValue?: (value: T) => unknown },
): Promise<{ value: T; replayed: boolean }> {
  if (key.length < 8 || key.length > 200) {
    throw new ApiError(400, "bad_request", "Idempotency-Key must contain 8 to 200 characters.");
  }
  const keyHash = sha256(`${endpoint}:${key}`);
  const requestHash = sha256(canonical(requestBody));
  // Prisma cannot deserialize PostgreSQL's void type. Casting preserves the
  // transaction-scoped blocking lock while returning a supported scalar.
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${keyHash}, 0))::text AS locked`;
  const existing = await tx.idempotencyRecord.findUnique({ where: { tenantId_keyHash: { tenantId, keyHash } } });
  if (existing && existing.expiresAt > new Date()) {
    if (existing.requestHash !== requestHash) {
      throw new ApiError(409, "idempotency_conflict", "The idempotency key was already used for a different request.");
    }
    return { value: existing.responseBody as T, replayed: true };
  }
  if (existing) await tx.idempotencyRecord.delete({ where: { id: existing.id } });
  const value = await work();
  const persisted = options?.persistedValue ? options.persistedValue(value) : value;
  const jsonValue = JSON.parse(JSON.stringify(persisted)) as Prisma.InputJsonValue;
  await tx.idempotencyRecord.create({
    data: {
      tenantId,
      keyHash,
      requestHash,
      statusCode: 201,
      responseBody: jsonValue,
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    },
  });
  return { value, replayed: false };
}
