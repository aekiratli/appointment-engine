import { describe, expect, it } from "vitest";
import { buildSegments, segmentsConflict } from "./segments";

describe("reservation segments", () => {
  it("runs appointment items back-to-back", () => {
    expect(buildSegments(0, [
      { resourceId: "a", durationMin: 30 },
      { resourceId: "b", durationMin: 45 },
    ])).toEqual([
      { resourceId: "a", startsAtMs: 0, endsAtMs: 1_800_000 },
      { resourceId: "b", startsAtMs: 1_800_000, endsAtMs: 4_500_000 },
    ]);
  });

  it("only conflicts for the same resource over an overlapping range", () => {
    const base = buildSegments(0, [{ resourceId: "a", durationMin: 30 }]);
    expect(segmentsConflict(base, buildSegments(1_800_000, [{ resourceId: "a", durationMin: 30 }]))).toBe(false);
    expect(segmentsConflict(base, buildSegments(900_000, [{ resourceId: "a", durationMin: 30 }]))).toBe(true);
    expect(segmentsConflict(base, buildSegments(900_000, [{ resourceId: "b", durationMin: 30 }]))).toBe(false);
  });
});
