import { hostname } from "node:os";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { runNotificationBatch } from "../src/notifications/worker.ts";

const databaseUrl = process.env.NOTIFICATION_DATABASE_URL ?? process.env.DATABASE_URL;
const webhookUrl = process.env.NOTIFICATION_WEBHOOK_URL;
const webhookSecret = process.env.NOTIFICATION_WEBHOOK_SECRET;
const once = process.argv.includes("--once");
const batchSize = Number(process.env.NOTIFICATION_WORKER_BATCH_SIZE ?? 25);
const pollMs = Number(process.env.NOTIFICATION_WORKER_POLL_MS ?? 5_000);

if (!databaseUrl || !webhookUrl || !webhookSecret || webhookSecret.length < 32) {
  throw new Error(
    "DATABASE_URL (or NOTIFICATION_DATABASE_URL), NOTIFICATION_WEBHOOK_URL, and a 32+ character NOTIFICATION_WEBHOOK_SECRET are required.",
  );
}
if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 100) {
  throw new Error("NOTIFICATION_WORKER_BATCH_SIZE must be an integer between 1 and 100.");
}
if (!Number.isInteger(pollMs) || pollMs < 250 || pollMs > 60_000) {
  throw new Error("NOTIFICATION_WORKER_POLL_MS must be an integer between 250 and 60000.");
}

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
const workerId = `${hostname()}-${process.pid}`;
let stopping = false;
process.once("SIGINT", () => { stopping = true; });
process.once("SIGTERM", () => { stopping = true; });

try {
  do {
    const result = await runNotificationBatch(prisma, {
      webhookUrl,
      webhookSecret,
      workerId,
      batchSize,
    });
    process.stdout.write(`${JSON.stringify({ workerId, ...result, timestamp: new Date().toISOString() })}\n`);
    if (once) break;
    if (!stopping && result.claimed === 0) {
      await new Promise((resolve) => setTimeout(resolve, pollMs));
    }
  } while (!stopping);
} finally {
  await prisma.$disconnect();
}
