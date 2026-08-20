import { formatInTimeZone, fromZonedTime } from "date-fns-tz";
import { intersectRanges, parseClock, subtractRanges, type TimeRange } from "./ranges";

export interface ScheduleWindowRow {
  startTime: string;
  endTime: string;
  isClosed: boolean;
  breaks: { startTime: string; endTime: string }[];
}

export function scheduleWindows(rows: ScheduleWindowRow[]): TimeRange[] {
  return rows.flatMap((row) => {
    if (row.isClosed) return [];
    return subtractRanges(
      [{ start: parseClock(row.startTime), end: parseClock(row.endTime) }],
      row.breaks.map((item) => ({ start: parseClock(item.startTime), end: parseClock(item.endTime) })),
    );
  });
}

export function resolveResourceWindows(locationWindows: TimeRange[], scheduleRows: ScheduleWindowRow[]): TimeRange[] {
  if (!scheduleRows.length) return locationWindows;
  return intersectRanges(locationWindows, scheduleWindows(scheduleRows));
}

export function slotInstant(date: string, time: string, timezone: string): Date | null {
  const instant = fromZonedTime(`${date}T${time}:00`, timezone);
  return formatInTimeZone(instant, timezone, "yyyy-MM-dd'T'HH:mm") === `${date}T${time}` ? instant : null;
}
