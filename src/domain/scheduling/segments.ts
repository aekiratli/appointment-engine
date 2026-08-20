export interface SegmentItem {
  resourceId: string;
  durationMin: number;
}

export interface Segment {
  resourceId: string;
  startsAtMs: number;
  endsAtMs: number;
}

export function buildSegments(startsAtMs: number, items: SegmentItem[]): Segment[] {
  let cursor = startsAtMs;
  return items.map((item) => {
    const segment = {
      resourceId: item.resourceId,
      startsAtMs: cursor,
      endsAtMs: cursor + item.durationMin * 60_000,
    };
    cursor = segment.endsAtMs;
    return segment;
  });
}

export function segmentsConflict(left: Segment[], right: Segment[]): boolean {
  return left.some((a) =>
    right.some((b) => a.resourceId === b.resourceId && a.startsAtMs < b.endsAtMs && b.startsAtMs < a.endsAtMs),
  );
}
