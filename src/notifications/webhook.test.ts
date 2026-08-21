import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { deliverNotificationWebhook, retryDelayMs, webhookSignature } from "./webhook";

describe("notification webhook", () => {
  it("signs and sends a stable, idempotent envelope", async () => {
    const fetcher = vi.fn(async () => new Response(null, { status: 204 })) as unknown as typeof fetch;
    await deliverNotificationWebhook("https://notify.example.test/events", "a".repeat(32), {
      id: "event-1",
      tenantId: "tenant-1",
      event: "appointment_confirmed",
      recipient: { email: "ada@example.com" },
      payload: { appointment: { id: "appointment-1" } },
      createdAt: "2026-08-21T10:00:00.000Z",
    }, fetcher);
    const [, init] = vi.mocked(fetcher).mock.calls[0];
    const requestBody = String(init?.body);
    const expected = `sha256=${createHmac("sha256", "a".repeat(32)).update(requestBody).digest("hex")}`;
    expect(init?.headers).toMatchObject({
      "Idempotency-Key": "event-1",
      "X-Appointment-Engine-Signature": expected,
    });
    expect(JSON.parse(requestBody)).toMatchObject({ schemaVersion: 1, id: "event-1" });
  });

  it("rejects non-success responses and caps exponential retries", async () => {
    const fetcher = vi.fn(async () => new Response("down", { status: 503 })) as unknown as typeof fetch;
    await expect(deliverNotificationWebhook("https://notify.example.test/events", "b".repeat(32), {
      id: "event-2", tenantId: "tenant-1", event: "appointment_reminder",
      recipient: {}, payload: {}, createdAt: new Date(),
    }, fetcher)).rejects.toThrow("503: down");
    expect(webhookSignature("payload", "secret")).toMatch(/^sha256=[a-f0-9]{64}$/);
    expect(retryDelayMs(20)).toBe(3_600_000);
  });
});
