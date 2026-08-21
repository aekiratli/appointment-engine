import "server-only";
import { Prisma, type AppointmentSource, type AppointmentStatus } from "@prisma/client";
import Decimal from "decimal.js";
import type { TenantTx } from "@/lib/db";
import { ApiError } from "@/lib/errors";
import { randomToken, sha256, tokenMatches } from "@/lib/crypto";
import { serverEnv } from "@/lib/env";
import { computeAvailability, type AvailabilityInput } from "./availability";
import { buildSegments } from "./scheduling/segments";
import {
  enqueueAppointmentCanceled,
  enqueueAppointmentConfirmed,
  enqueueAppointmentRescheduled,
  enqueueManageLink,
} from "./notifications";

const appointmentInclude = {
  customer: { select: { id: true, name: true, normalizedPhone: true, email: true } },
  location: { select: { id: true, name: true, slug: true, timezone: true } },
  items: {
    orderBy: { sortOrder: "asc" as const },
    select: {
      id: true,
      serviceId: true,
      resourceId: true,
      sortOrder: true,
      serviceName: true,
      durationMin: true,
      price: true,
      resource: { select: { name: true } },
    },
  },
} satisfies Prisma.AppointmentInclude;

interface CustomerInput {
  name: string;
  phone?: string | null;
  email?: string | null;
  metadata?: Record<string, unknown>;
}

export interface CreateAppointmentInput extends AvailabilityInput {
  time: string;
  customerId?: string | null;
  customer?: CustomerInput | null;
  note?: string | null;
  consentMetadata?: Record<string, unknown> | null;
  source: AppointmentSource;
}

async function resolveCustomer(
  tx: TenantTx,
  tenantId: string,
  customerId: string | null | undefined,
  input: CustomerInput | null | undefined,
): Promise<string | null> {
  if (customerId) {
    const exists = await tx.customer.findFirst({ where: { id: customerId, tenantId, deletedAt: null }, select: { id: true } });
    if (!exists) throw new ApiError(404, "not_found", "Customer not found.");
    return exists.id;
  }
  if (!input) return null;
  const data = {
    name: input.name,
    email: input.email ?? null,
    metadata: (input.metadata ?? {}) as Prisma.InputJsonValue,
  };
  if (input.phone) {
    const customer = await tx.customer.upsert({
      where: { tenantId_normalizedPhone: { tenantId, normalizedPhone: input.phone } },
      create: { tenantId, normalizedPhone: input.phone, ...data },
      // Public/integration input must not rename an existing customer.
      update: {},
      select: { id: true },
    });
    return customer.id;
  }
  return (await tx.customer.create({ data: { tenantId, normalizedPhone: null, ...data }, select: { id: true } })).id;
}

export async function createAppointment(
  tx: TenantTx,
  tenantId: string,
  input: CreateAppointmentInput,
  options?: { publicOnly?: boolean; issueManageToken?: boolean; ignoreLeadTime?: boolean },
) {
  const availability = await computeAvailability(tx, tenantId, input, {
    publicOnly: options?.publicOnly,
    ignoreLeadTime: options?.ignoreLeadTime,
  });
  const slot = availability.slots.find((candidate) => candidate.time === input.time);
  if (!slot) throw new ApiError(409, "slot_conflict", "The requested time is not available.");

  const resourceIds = slot.freeResourceIdsByItem.map((free, index) => {
    const requested = input.items[index].resourceId;
    if (requested && !free.includes(requested)) throw new ApiError(409, "slot_conflict", "A requested resource is unavailable.");
    const selected = requested ?? free[0];
    if (!selected) throw new ApiError(409, "slot_conflict", "No resource can perform the requested service.");
    return selected;
  });
  const services = await tx.service.findMany({
    where: { tenantId, id: { in: input.items.map((item) => item.serviceId) }, deletedAt: null },
    select: { id: true, name: true, durationMin: true, price: true },
  });
  const byService = new Map(services.map((service) => [service.id, service]));
  const customerId = await resolveCustomer(tx, tenantId, input.customerId, input.customer);
  const manageToken = options?.issueManageToken ? randomToken() : null;
  const manageTokenExpiresAt = manageToken
    ? new Date(Date.now() + serverEnv().MANAGE_TOKEN_TTL_MIN * 60_000)
    : null;
  const startsAt = new Date(slot.startsAt);
  const endsAt = new Date(slot.endsAt);
  const appointment = await tx.appointment.create({
    data: {
      tenantId,
      locationId: input.locationId,
      customerId,
      startsAt,
      endsAt,
      source: input.source,
      note: input.note ?? null,
      manageTokenHash: manageToken ? sha256(manageToken) : null,
      manageTokenExpiresAt,
      consentMetadata: input.consentMetadata
        ? input.consentMetadata as Prisma.InputJsonValue
        : Prisma.JsonNull,
    },
    select: { id: true },
  });

  let cursor = startsAt.getTime();
  for (let index = 0; index < input.items.length; index += 1) {
    const requested = input.items[index];
    const service = byService.get(requested.serviceId);
    if (!service) throw new ApiError(400, "bad_request", "A selected service no longer exists.");
    const item = await tx.appointmentItem.create({
      data: {
        tenantId,
        appointmentId: appointment.id,
        serviceId: service.id,
        resourceId: resourceIds[index],
        sortOrder: index,
        serviceName: service.name,
        durationMin: service.durationMin,
        price: service.price ? new Decimal(service.price.toString()).toFixed(2) : null,
      },
      select: { id: true },
    });
    const segmentEnd = cursor + service.durationMin * 60_000;
    await tx.reservationSegment.create({
      data: {
        tenantId,
        locationId: input.locationId,
        appointmentId: appointment.id,
        appointmentItemId: item.id,
        resourceId: resourceIds[index],
        startsAt: new Date(cursor),
        endsAt: new Date(segmentEnd),
      },
    });
    cursor = segmentEnd;
  }
  const data = await tx.appointment.findFirstOrThrow({
    where: { id: appointment.id, tenantId },
    omit: { manageTokenHash: true },
    include: appointmentInclude,
  });
  await enqueueAppointmentConfirmed(tx, tenantId, appointment.id, manageToken);
  return { appointment: data, manageToken };
}

export async function getAppointment(tx: TenantTx, tenantId: string, appointmentId: string) {
  const appointment = await tx.appointment.findFirst({
    where: { id: appointmentId, tenantId },
    omit: { manageTokenHash: true },
    include: appointmentInclude,
  });
  if (!appointment) throw new ApiError(404, "not_found", "Appointment not found.");
  return appointment;
}

export async function assertManageToken(
  tx: TenantTx,
  tenantId: string,
  appointmentId: string,
  token: string,
) {
  const appointment = await tx.appointment.findFirst({
    where: { id: appointmentId, tenantId },
    select: { manageTokenHash: true, manageTokenExpiresAt: true },
  });
  if (
    !appointment
    || (appointment.manageTokenExpiresAt && appointment.manageTokenExpiresAt <= new Date())
    || !tokenMatches(token, appointment.manageTokenHash)
  ) {
    throw new ApiError(404, "not_found", "Appointment not found.");
  }
}

export async function rescheduleAppointment(
  tx: TenantTx,
  tenantId: string,
  appointmentId: string,
  date: string,
  time: string,
  options?: { enforceCancelLimit?: boolean; publicOnly?: boolean },
) {
  const existing = await getAppointment(tx, tenantId, appointmentId);
  if (existing.status === "canceled") throw new ApiError(409, "conflict", "A canceled appointment cannot be rescheduled.");
  if (options?.enforceCancelLimit) await enforceChangeLimit(tx, tenantId, existing.startsAt);
  const availabilityInput = {
    locationId: existing.locationId,
    date,
    items: existing.items.map((item) => ({ serviceId: item.serviceId, resourceId: item.resourceId })),
  };
  const availability = await computeAvailability(tx, tenantId, availabilityInput, {
    excludeAppointmentId: appointmentId,
    publicOnly: options?.publicOnly,
  });
  const slot = availability.slots.find((candidate) => candidate.time === time);
  if (!slot) throw new ApiError(409, "slot_conflict", "The requested time is not available.");

  const startsAt = new Date(slot.startsAt);
  const segments = buildSegments(startsAt.getTime(), existing.items.map((item) => ({
    resourceId: item.resourceId,
    durationMin: item.durationMin,
  })));
  await tx.reservationSegment.deleteMany({ where: { tenantId, appointmentId } });
  for (let index = 0; index < existing.items.length; index += 1) {
    const item = existing.items[index];
    const segment = segments[index];
    await tx.reservationSegment.create({
      data: {
        tenantId,
        locationId: existing.locationId,
        appointmentId,
        appointmentItemId: item.id,
        resourceId: item.resourceId,
        startsAt: new Date(segment.startsAtMs),
        endsAt: new Date(segment.endsAtMs),
      },
    });
  }
  await tx.appointment.update({
    where: { id: appointmentId },
    data: { startsAt, endsAt: new Date(slot.endsAt) },
  });
  await enqueueAppointmentRescheduled(tx, tenantId, appointmentId);
  return getAppointment(tx, tenantId, appointmentId);
}

async function enforceChangeLimit(tx: TenantTx, tenantId: string, startsAt: Date): Promise<void> {
  const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { cancelLimitMin: true } });
  if (Date.now() > startsAt.getTime() - tenant.cancelLimitMin * 60_000) {
    throw new ApiError(409, "conflict", "This appointment can no longer be changed online.");
  }
}

export async function cancelAppointment(
  tx: TenantTx,
  tenantId: string,
  appointmentId: string,
  reason?: string | null,
  options?: { enforceCancelLimit?: boolean },
) {
  const appointment = await tx.appointment.findFirst({
    where: { id: appointmentId, tenantId },
    select: { startsAt: true, status: true },
  });
  if (!appointment) throw new ApiError(404, "not_found", "Appointment not found.");
  if (appointment.status === "canceled") return getAppointment(tx, tenantId, appointmentId);
  if (options?.enforceCancelLimit) await enforceChangeLimit(tx, tenantId, appointment.startsAt);
  await tx.appointment.update({
    where: { id: appointmentId },
    data: { status: "canceled", canceledAt: new Date(), cancelReason: reason ?? null },
  });
  await tx.reservationSegment.updateMany({
    where: { tenantId, appointmentId },
    data: { blocksAvailability: false },
  });
  await enqueueAppointmentCanceled(tx, tenantId, appointmentId);
  return getAppointment(tx, tenantId, appointmentId);
}

export async function requestManageLink(
  tx: TenantTx,
  tenantId: string,
  appointmentId: string,
): Promise<void> {
  const token = randomToken();
  const queued = await enqueueManageLink(tx, tenantId, appointmentId, token);
  if (!queued) return;
  await tx.appointment.update({
    where: { id: appointmentId },
    data: {
      manageTokenHash: sha256(token),
      manageTokenExpiresAt: new Date(Date.now() + serverEnv().MANAGE_TOKEN_TTL_MIN * 60_000),
    },
  });
}

export async function updateAppointmentStatus(
  tx: TenantTx,
  tenantId: string,
  appointmentId: string,
  status: Exclude<AppointmentStatus, "canceled">,
) {
  const existing = await tx.appointment.findFirst({ where: { id: appointmentId, tenantId }, select: { status: true } });
  if (!existing) throw new ApiError(404, "not_found", "Appointment not found.");
  if (existing.status === "canceled") throw new ApiError(409, "conflict", "A canceled appointment cannot change status.");
  await tx.appointment.update({ where: { id: appointmentId }, data: { status } });
  return getAppointment(tx, tenantId, appointmentId);
}
