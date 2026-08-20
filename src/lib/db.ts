import "server-only";
import { PrismaClient, Prisma } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { serverEnv } from "./env";

const globalDb = globalThis as unknown as { appointmentEngineDb?: PrismaClient };

export function db(): PrismaClient {
  if (!globalDb.appointmentEngineDb) {
    globalDb.appointmentEngineDb = new PrismaClient({
      adapter: new PrismaPg({ connectionString: serverEnv().DATABASE_URL }),
    });
  }
  return globalDb.appointmentEngineDb;
}

export type TenantTx = Prisma.TransactionClient;

/**
 * Every tenant operation runs in a transaction carrying a transaction-local
 * tenant id. RLS reads this setting; repositories still include tenantId in
 * every predicate so isolation has two independent enforcement layers.
 */
export async function withTenant<T>(
  tenantId: string,
  work: (tx: TenantTx) => Promise<T>,
  options?: { isolationLevel?: Prisma.TransactionIsolationLevel },
): Promise<T> {
  return db().$transaction(async (tx) => {
    await tx.$executeRawUnsafe("SET LOCAL ROLE appointment_engine_app");
    await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenantId}, true)`;
    return work(tx);
  }, { isolationLevel: options?.isolationLevel ?? Prisma.TransactionIsolationLevel.ReadCommitted });
}
