import "server-only";
import { formatInTimeZone, fromZonedTime } from "date-fns-tz";
import type { TenantTx } from "@/lib/db";
import { ApiError } from "@/lib/errors";
import { computeMultiResourceSlots } from "./scheduling/slots";
import { formatClock, type TimeRange } from "./scheduling/ranges";
import { resolveResourceWindows, scheduleWindows, slotInstant } from "./scheduling/calendar";

const weekdays = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;

function weekday(date: string): (typeof weekdays)[number] {
  const [year, month, day] = date.split("-").map(Number);
  return weekdays[new Date(Date.UTC(year, month - 1, day)).getUTCDay()];
}

function nextDate(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  const value = new Date(Date.UTC(year, month - 1, day + 1));
  return value.toISOString().slice(0, 10);
}

function minuteOnDate(value: Date, date: string, timezone: string): number {
  const localDate = formatInTimeZone(value, timezone, "yyyy-MM-dd");
  if (localDate < date) return 0;
  if (localDate > date) return 1440;
  return Number(formatInTimeZone(value, timezone, "HH")) * 60 + Number(formatInTimeZone(value, timezone, "mm"));
}

export interface AvailabilityInput {
  locationId: string;
  date: string;
  items: { serviceId: string; resourceId: string | null }[];
}

export interface AvailabilityResult {
  date: string;
  timezone: string;
  durationMin: number;
  unbookableServiceIds: string[];
  slots: Array<{
    time: string;
    startsAt: string;
    endsAt: string;
    freeResourceIdsByItem: string[][];
  }>;
}

export async function computeAvailability(
  tx: TenantTx,
  tenantId: string,
  input: AvailabilityInput,
  options?: { excludeAppointmentId?: string; ignoreLeadTime?: boolean; publicOnly?: boolean },
): Promise<AvailabilityResult> {
  const location = await tx.location.findFirst({
    where: { id: input.locationId, tenantId, deletedAt: null, isActive: true },
    select: { id: true, timezone: true, tenant: { select: { slotIntervalMin: true, bookingLeadMin: true } } },
  });
  if (!location) throw new ApiError(404, "not_found", "Location not found.");
  const day = weekday(input.date);
  const dayStart = fromZonedTime(`${input.date}T00:00:00`, location.timezone);
  const dayEnd = fromZonedTime(`${nextDate(input.date)}T00:00:00`, location.timezone);

  const [services, locationSchedules, resources, reservations, timeOff] = await Promise.all([
    tx.service.findMany({
      where: {
        tenantId,
        id: { in: input.items.map((item) => item.serviceId) },
        deletedAt: null,
        isActive: true,
        ...(options?.publicOnly ? { publicBooking: true } : {}),
        locations: { some: { locationId: input.locationId, tenantId } },
      },
      select: { id: true, durationMin: true },
    }),
    tx.weeklySchedule.findMany({
      where: { tenantId, locationId: input.locationId, resourceId: null, weekday: day },
      select: { startTime: true, endTime: true, isClosed: true, breaks: { select: { startTime: true, endTime: true } } },
    }),
    tx.resource.findMany({
      where: {
        tenantId,
        deletedAt: null,
        isActive: true,
        ...(options?.publicOnly ? { publicBooking: true } : {}),
        locations: { some: { locationId: input.locationId, tenantId } },
      },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      select: {
        id: true,
        services: { where: { tenantId }, select: { serviceId: true } },
        schedules: {
          where: { tenantId, locationId: input.locationId, weekday: day },
          select: { startTime: true, endTime: true, isClosed: true, breaks: { select: { startTime: true, endTime: true } } },
        },
      },
    }),
    tx.reservationSegment.findMany({
      where: {
        tenantId,
        locationId: input.locationId,
        blocksAvailability: true,
        startsAt: { lt: dayEnd },
        endsAt: { gt: dayStart },
        ...(options?.excludeAppointmentId ? { appointmentId: { not: options.excludeAppointmentId } } : {}),
      },
      select: { resourceId: true, startsAt: true, endsAt: true },
    }),
    tx.timeOff.findMany({
      where: {
        tenantId,
        OR: [{ locationId: input.locationId }, { locationId: null }],
        startsAt: { lt: dayEnd },
        endsAt: { gt: dayStart },
      },
      select: { resourceId: true, startsAt: true, endsAt: true },
    }),
  ]);

  if (services.length !== new Set(input.items.map((item) => item.serviceId)).size) {
    throw new ApiError(400, "bad_request", "One or more services are unavailable at this location.");
  }
  const byService = new Map(services.map((service) => [service.id, service]));
  const lines = input.items.map((item) => ({ ...item, durationMin: byService.get(item.serviceId)!.durationMin }));
  const durationMin = lines.reduce((sum, item) => sum + item.durationMin, 0);
  const locationWindows = scheduleWindows(locationSchedules);
  const hasAnyLinks = resources.some((resource) => resource.services.length > 0);

  const resourceWindows = resources.map((resource) => {
    return resolveResourceWindows(locationWindows, resource.schedules);
  });
  const pools = lines.map((line) => resources.flatMap((resource, index) => {
    if (line.resourceId && resource.id !== line.resourceId) return [];
    if (hasAnyLinks && !resource.services.some((link) => link.serviceId === line.serviceId)) return [];
    return [index];
  }));
  const unbookableServiceIds = [...new Set(lines.filter((_, index) => !pools[index].length).map((line) => line.serviceId))];

  const busyByResource = new Map(resources.map((resource) => [resource.id, [] as TimeRange[]]));
  for (const item of [...reservations, ...timeOff]) {
    busyByResource.get(item.resourceId)?.push({
      start: minuteOnDate(item.startsAt, input.date, location.timezone),
      end: minuteOnDate(item.endsAt, input.date, location.timezone),
    });
  }

  const today = formatInTimeZone(new Date(), location.timezone, "yyyy-MM-dd");
  const nowMin = Number(formatInTimeZone(new Date(), location.timezone, "HH")) * 60
    + Number(formatInTimeZone(new Date(), location.timezone, "mm"));
  const minStart = options?.publicOnly && input.date < today
    ? 1440
    : !options?.ignoreLeadTime && today === input.date
      ? nowMin + location.tenant.bookingLeadMin
      : 0;
  const slots = computeMultiResourceSlots({
    items: lines.map((line, index) => ({ durationMin: line.durationMin, pool: pools[index] })),
    resources: resources.map((resource, index) => ({
      windows: resourceWindows[index],
      busy: busyByResource.get(resource.id) ?? [],
    })),
    slotInterval: location.tenant.slotIntervalMin,
    minStart,
  });

  return {
    date: input.date,
    timezone: location.timezone,
    durationMin,
    unbookableServiceIds,
    slots: slots.flatMap((slot) => {
      const time = formatClock(slot.start);
      const startsAt = slotInstant(input.date, time, location.timezone);
      // Drop nonexistent wall-clock times during a forward DST transition.
      if (!startsAt) return [];
      return [{
        time,
        startsAt: startsAt.toISOString(),
        endsAt: new Date(startsAt.getTime() + durationMin * 60_000).toISOString(),
        freeResourceIdsByItem: slot.freeByItem.map((indices) => indices.map((index) => resources[index].id)),
      }];
    }),
  };
}
