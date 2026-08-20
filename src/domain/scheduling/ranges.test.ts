import { describe, expect, it } from "vitest";
import { formatClock, intersectRanges, mergeRanges, overlaps, parseClock, subtractRanges } from "./ranges";

describe("range operations", () => {
  it("uses half-open intervals", () => {
    expect(overlaps({ start: 60, end: 120 }, { start: 120, end: 180 })).toBe(false);
    expect(overlaps({ start: 60, end: 121 }, { start: 120, end: 180 })).toBe(true);
  });

  it("merges and intersects windows", () => {
    expect(mergeRanges([{ start: 10, end: 20 }, { start: 20, end: 30 }])).toEqual([{ start: 10, end: 30 }]);
    expect(intersectRanges([{ start: 10, end: 30 }], [{ start: 20, end: 40 }])).toEqual([{ start: 20, end: 30 }]);
  });

  it("cuts breaks out of a day", () => {
    expect(subtractRanges([{ start: 540, end: 1080 }], [{ start: 720, end: 780 }])).toEqual([
      { start: 540, end: 720 },
      { start: 780, end: 1080 },
    ]);
  });

  it("parses and formats wall clocks", () => {
    expect(parseClock("09:15")).toBe(555);
    expect(formatClock(555)).toBe("09:15");
    expect(() => parseClock("24:00")).toThrow("invalid_clock");
  });
});
