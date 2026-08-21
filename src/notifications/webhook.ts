import { createHmac } from "node:crypto";

export interface WebhookNotification {
  id: string;
  tenantId: string;
  event: string;
  recipient: unknown;
  payload: unknown;
  createdAt: Date | string;
}

export function webhookSignature(body: string, secret: string): string {
  return `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
}

export async function deliverNotificationWebhook(
  url: string,
  secret: string,
  notification: WebhookNotification,
  fetcher: typeof fetch = fetch,
): Promise<void> {
  const body = JSON.stringify({
    schemaVersion: 1,
    id: notification.id,
    tenantId: notification.tenantId,
    event: notification.event,
    recipient: notification.recipient,
    payload: notification.payload,
    occurredAt: new Date(notification.createdAt).toISOString(),
  });
  const response = await fetcher(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": notification.id,
      "X-Appointment-Engine-Signature": webhookSignature(body, secret),
    },
    body,
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    const responseText = await response.text().catch(() => "");
    throw new Error(`Notification webhook returned ${response.status}${responseText ? `: ${responseText.slice(0, 300)}` : ""}`);
  }
}

export function retryDelayMs(attempt: number): number {
  return Math.min(60 * 60_000, 5_000 * 2 ** Math.max(0, attempt - 1));
}
