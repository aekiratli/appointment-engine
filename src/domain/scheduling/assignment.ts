import { overlaps, type TimeRange } from "./ranges";

export interface AssignableItem {
  serviceId: string;
  resourceId: string | null;
  durationMin: number;
}

export interface ResourceCandidate {
  id: string;
  serviceIds: Set<string> | null;
  windows: TimeRange[];
  busy: TimeRange[];
}

export function assignResources(
  startMin: number,
  items: AssignableItem[],
  resources: ResourceCandidate[],
): (string | null)[] {
  const chosen: (string | null)[] = [];
  let cursor = startMin;
  for (const item of items) {
    const span = { start: cursor, end: cursor + item.durationMin };
    cursor = span.end;
    if (item.resourceId) {
      chosen.push(item.resourceId);
      continue;
    }
    const candidate = resources.find((resource) => {
      if (resource.serviceIds && !resource.serviceIds.has(item.serviceId)) return false;
      if (!resource.windows.some((window) => window.start <= span.start && span.end <= window.end)) return false;
      return !resource.busy.some((range) => overlaps(span, range));
    });
    chosen.push(candidate?.id ?? null);
  }
  return chosen;
}
