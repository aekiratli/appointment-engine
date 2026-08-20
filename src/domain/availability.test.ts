import { describe, expect, it } from "vitest";
import { resolveResourceWindows, scheduleWindows, slotInstant } from "./scheduling/calendar";

describe("availability wall-clock rules", () => {
  it("carves configured breaks out of location hours", () => {
    expect(scheduleWindows([{
      startTime: "09:00",
      endTime: "18:00",
      isClosed: false,
      breaks: [{ startTime: "12:00", endTime: "13:00" }],
    }])).toEqual([{ start: 540, end: 720 }, { start: 780, end: 1080 }]);
  });

  it("does not fall back to location hours when a resource is explicitly closed", () => {
    expect(resolveResourceWindows([{ start: 540, end: 1080 }], [{
      startTime: "09:00",
      endTime: "18:00",
      isClosed: true,
      breaks: [],
    }])).toEqual([]);
  });

  it("drops a nonexistent wall clock during a DST jump", () => {
    expect(slotInstant("2026-03-08", "02:30", "America/New_York")).toBeNull();
    expect(slotInstant("2026-03-08", "03:30", "America/New_York")?.toISOString()).toBe("2026-03-08T07:30:00.000Z");
  });
});
