import { describe, expect, it } from "vitest";
import { customerCreateSchema, localDate, scheduleReplaceSchema, timezone } from "./schemas";

describe("public schemas", () => {
  it("rejects impossible calendar dates and unknown timezones", () => {
    expect(localDate.safeParse("2026-02-29").success).toBe(false);
    expect(localDate.safeParse("2028-02-29").success).toBe(true);
    expect(timezone.safeParse("Not/A_Zone").success).toBe(false);
    expect(timezone.safeParse("Europe/Istanbul").success).toBe(true);
  });

  it("requires a reachable customer identity", () => {
    expect(customerCreateSchema.safeParse({ name: "Ada", metadata: {} }).success).toBe(false);
    expect(customerCreateSchema.safeParse({ name: "Ada", phone: "+905551112233", metadata: {} }).success).toBe(true);
  });

  it("rejects duplicate weekdays in a schedule replacement", () => {
    const day = { weekday: "mon", startTime: "09:00", endTime: "18:00", isClosed: false, breaks: [] } as const;
    expect(scheduleReplaceSchema.safeParse({ resourceId: null, days: [day, day] }).success).toBe(false);
  });
});
