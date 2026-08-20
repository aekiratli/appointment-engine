import { mergeRanges, overlaps, type TimeRange } from "./ranges";

export interface SlotItem {
  durationMin: number;
  /** Indices of resources that may perform this item. */
  pool: number[];
}

export interface SlotResource {
  windows: TimeRange[];
  busy: TimeRange[];
}

export interface MultiResourceSlot {
  start: number;
  /** Available resource indices, parallel to the requested items. */
  freeByItem: number[][];
}

export function computeMultiResourceSlots(input: {
  items: SlotItem[];
  resources: SlotResource[];
  slotInterval: number;
  minStart?: number;
}): MultiResourceSlot[] {
  const { items, resources, slotInterval } = input;
  const minStart = input.minStart ?? 0;
  const duration = items.reduce((sum, item) => sum + item.durationMin, 0);
  if (!items.length || duration <= 0 || slotInterval <= 0 || items.some((item) => !item.pool.length)) return [];

  const normalized = resources.map((resource) => ({
    windows: mergeRanges(resource.windows),
    busy: mergeRanges(resource.busy),
  }));
  const openUnion = mergeRanges(normalized.flatMap((resource) => resource.windows));
  const anchors = [...new Set(normalized.flatMap((resource) => resource.windows.map((window) => window.start)))];
  const fits = (index: number, range: TimeRange) => {
    const resource = normalized[index];
    return (
      resource.windows.some((window) => window.start <= range.start && range.end <= window.end) &&
      !resource.busy.some((busy) => overlaps(range, busy))
    );
  };

  const result = new Map<number, number[][]>();
  for (const window of openUnion) {
    for (const anchor of anchors) {
      let start = anchor < window.start
        ? anchor + Math.ceil((window.start - anchor) / slotInterval) * slotInterval
        : anchor;
      for (; start + duration <= window.end; start += slotInterval) {
        if (start < minStart || result.has(start)) continue;
        const freeByItem: number[][] = [];
        let cursor = start;
        for (const item of items) {
          const span = { start: cursor, end: cursor + item.durationMin };
          cursor = span.end;
          const free = item.pool.filter((resourceIndex) => fits(resourceIndex, span));
          if (!free.length) break;
          freeByItem.push(free);
        }
        if (freeByItem.length === items.length) result.set(start, freeByItem);
      }
    }
  }
  return [...result.entries()]
    .sort(([a], [b]) => a - b)
    .map(([start, freeByItem]) => ({ start, freeByItem }));
}
