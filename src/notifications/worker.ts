import type { NotificationEvent, Prisma, PrismaClient } from "@prisma/client";
import { deliverNotificationWebhook, retryDelayMs } from "./webhook.ts";

interface ClaimedNotification {
  id: string;
  tenant_id: string;
  event: NotificationEvent;
  recipient: Prisma.JsonValue;
  payload: Prisma.JsonValue;
  attempts: number;
  max_attempts: number;
  created_at: Date;
}

export interface NotificationWorkerConfig {
  webhookUrl: string;
  webhookSecret: string;
  workerId: string;
  batchSize?: number;
  fetcher?: typeof fetch;
}

function errorMessage(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).slice(0, 1000);
}

export async function runNotificationBatch(
  prisma: PrismaClient,
  config: NotificationWorkerConfig,
): Promise<{ claimed: number; delivered: number; failed: number }> {
  const batchSize = Math.max(1, Math.min(config.batchSize ?? 25, 100));
  const claimed = await prisma.$queryRaw<ClaimedNotification[]>`
    WITH candidates AS (
      SELECT id
      FROM notification_outbox
      WHERE (
        (status = 'pending' AND available_at <= now())
        OR (status = 'processing' AND locked_at < now() - interval '15 minutes')
      )
      ORDER BY available_at ASC, created_at ASC
      FOR UPDATE SKIP LOCKED
      LIMIT ${batchSize}
    )
    UPDATE notification_outbox AS outbox
    SET status = 'processing', locked_at = now(), locked_by = ${config.workerId}, updated_at = now()
    FROM candidates
    WHERE outbox.id = candidates.id
    RETURNING outbox.id, outbox.tenant_id, outbox.event, outbox.recipient, outbox.payload,
      outbox.attempts, outbox.max_attempts, outbox.created_at
  `;

  let delivered = 0;
  let failed = 0;
  for (const notification of claimed) {
    try {
      await deliverNotificationWebhook(config.webhookUrl, config.webhookSecret, {
        id: notification.id,
        tenantId: notification.tenant_id,
        event: notification.event,
        recipient: notification.recipient,
        payload: notification.payload,
        createdAt: notification.created_at,
      }, config.fetcher);
      const result = await prisma.notificationOutbox.updateMany({
        where: { id: notification.id, status: "processing", lockedBy: config.workerId },
        data: {
          status: "delivered",
          deliveredAt: new Date(),
          attempts: { increment: 1 },
          lockedAt: null,
          lockedBy: null,
          lastError: null,
          // Successful action links and invitation tokens must not remain at rest.
          payload: { redactedAfterDelivery: true },
        },
      });
      delivered += result.count;
    } catch (error) {
      const attempts = notification.attempts + 1;
      const terminal = attempts >= notification.max_attempts;
      const result = await prisma.notificationOutbox.updateMany({
        where: { id: notification.id, status: "processing", lockedBy: config.workerId },
        data: {
          status: terminal ? "failed" : "pending",
          attempts,
          availableAt: terminal ? undefined : new Date(Date.now() + retryDelayMs(attempts)),
          lockedAt: null,
          lockedBy: null,
          lastError: errorMessage(error),
        },
      });
      failed += result.count;
    }
  }
  return { claimed: claimed.length, delivered, failed };
}
