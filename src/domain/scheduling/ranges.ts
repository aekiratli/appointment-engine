export interface TimeRange {
  /** Inclusive minutes from local midnight. */
  start: number;
  /** Exclusive minutes from local midnight. */
  end: number;
}

export function overlaps(a: TimeRange, b: TimeRange): boolean {
  return a.start < b.end && b.start < a.end;
}

export function mergeRanges(ranges: TimeRange[]): TimeRange[] {
  const sorted = ranges
    .filter((range) => range.end > range.start)
    .map((range) => ({ ...range }))
    .sort((a, b) => a.start - b.start || a.end - b.end);
  const result: TimeRange[] = [];
  for (const range of sorted) {
    const previous = result.at(-1);
    if (previous && range.start <= previous.end) previous.end = Math.max(previous.end, range.end);
    else result.push(range);
  }
  return result;
}

export function intersectRanges(left: TimeRange[], right: TimeRange[]): TimeRange[] {
  const result: TimeRange[] = [];
  for (const a of left) {
    for (const b of right) {
      const start = Math.max(a.start, b.start);
      const end = Math.min(a.end, b.end);
      if (end > start) result.push({ start, end });
    }
  }
  return mergeRanges(result);
}

export function subtractRanges(windows: TimeRange[], holes: TimeRange[]): TimeRange[] {
  let result = mergeRanges(windows);
  for (const hole of mergeRanges(holes)) {
    result = result.flatMap((window) => {
      if (!overlaps(window, hole)) return [window];
      const pieces: TimeRange[] = [];
      if (window.start < hole.start) pieces.push({ start: window.start, end: hole.start });
      if (hole.end < window.end) pieces.push({ start: hole.end, end: window.end });
      return pieces;
    });
  }
  return result;
}

export function parseClock(value: string): number {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) throw new Error("invalid_clock");
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) throw new Error("invalid_clock");
  return hours * 60 + minutes;
}

export function formatClock(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return `${String(hours).padStart(2, "0")}:${String(rest).padStart(2, "0")}`;
}
