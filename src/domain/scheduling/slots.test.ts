import { describe, expect, it } from "vitest";
import { computeMultiResourceSlots } from "./slots";

describe("computeMultiResourceSlots", () => {
  it("fits sequential services onto different resources", () => {
    const result = computeMultiResourceSlots({
      items: [{ durationMin: 60, pool: [0] }, { durationMin: 30, pool: [1] }],
      resources: [
        { windows: [{ start: 540, end: 600 }], busy: [] },
        { windows: [{ start: 600, end: 660 }], busy: [] },
      ],
      slotInterval: 30,
    });
    expect(result).toEqual([{ start: 540, freeByItem: [[0], [1]] }]);
  });

  it("subtracts resource busy time", () => {
    const result = computeMultiResourceSlots({
      items: [{ durationMin: 30, pool: [0] }],
      resources: [{ windows: [{ start: 540, end: 660 }], busy: [{ start: 570, end: 600 }] }],
      slotInterval: 30,
    });
    expect(result.map((slot) => slot.start)).toEqual([540, 600, 630]);
  });

  it("honors the lead-time floor", () => {
    const result = computeMultiResourceSlots({
      items: [{ durationMin: 30, pool: [0] }],
      resources: [{ windows: [{ start: 540, end: 660 }], busy: [] }],
      slotInterval: 30,
      minStart: 610,
    });
    expect(result.map((slot) => slot.start)).toEqual([630]);
  });
});
