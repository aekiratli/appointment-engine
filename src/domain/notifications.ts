import "server-only";
import { Prisma, type NotificationEvent } from "@prisma/client";
import type { TenantTx } from "@/lib/db";
import { serverEnv } from "@/lib/env";

const notificationAppointmentSelect = {
  id: true,
  startsAt: true,
  endsAt: true,
  status: true,
  source: true,
  tenant: { select: { id: true, name: true, slug: true, reminderLeadMin: true } },
  location: { select: { id: true, name: true, slug: true, timezone: true, address: true } },
  customer: { select: { id: true, name: true, normalizedPhone: true, email: true } },
  items: {
    orderBy: { sortOrder: "asc" as const },
    select: {
      id: true,
      serviceId: true,
      resourceId: true,
      serviceName: true,
      durationMin: true,
      price: true,
      resource: { select: { name: true } },
    },
  },
} satisfies Prisma.AppointmentSelect;

type NotificationAppointment = Prisma.AppointmentGetPayload<{ select: typeof notificationAppointmentSelect }>;

function recipientFor(appointment: NotificationAppointment): Prisma.InputJsonObject | null {
  const customer = appointment.customer;
  if (!customer || (!customer.email && !customer.normalizedPhone)) return null;
  return {
    customerId: customer.id,
    name: customer.name,
    email: customer.email,
    phone: customer.normalizedPhone,
  };
}

function appointmentPayload(appointment: NotificationAppointment, manageToken?: string): Prisma.InputJsonObject {
  const manageUrl = manageToken ? publicManageUrl(appointment.tenant.slug, appointment.id, manageToken) : null;
  return {
    tenant: appointment.tenant,
    appointment: {
      id: appointment.id,
      startsAt: appointment.startsAt.toISOString(),
      endsAt: appointment.endsAt.toISOString(),
      status: appointment.status,
      source: appointment.source,
      location: appointment.location,
      items: appointment.items.map((item) => ({
        ...item,
        price: item.price?.toString() ?? null,
      })),
    },
    manageUrl,
  } as Prisma.InputJsonObject;
}

function publicManageUrl(tenantSlug: string, appointmentId: string, token: string): string {
  const url = new URL(`/bookings/${appointmentId}`, serverEnv().APP_ORIGIN);
  url.searchParams.set("tenant", tenantSlug);
  url.searchParams.set("token", token);
  return url.toString();
}

export function invitationUrl(token: string): string {
  const url = new URL("/invitations/accept", serverEnv().APP_ORIGIN);
  url.searchParams.set("token", token);
  return url.toString();
}

async function appointmentData(tx: TenantTx, tenantId: string, appointmentId: string) {
  return tx.appointment.findFirst({
    where: { id: appointmentId, tenantId },
    select: notificationAppointmentSelect,
  });
}

async function putOutbox(
  tx: TenantTx,
  input: {
    tenantId: string;
    appointmentId?: string;
    invitationId?: string;
    event: NotificationEvent;
    dedupeKey: string;
    recipient: Prisma.InputJsonObject;
    payload: Prisma.InputJsonObject;
    availableAt?: Date;
  },
): Promise<void> {
  await tx.notificationOutbox.upsert({
    where: { tenantId_dedupeKey: { tenantId: input.tenantId, dedupeKey: input.dedupeKey } },
    create: {
      tenantId: input.tenantId,
      appointmentId: input.appointmentId,
      invitationId: input.invitationId,
      event: input.event,
      dedupeKey: input.dedupeKey,
      recipient: input.recipient,
      payload: input.payload,
      availableAt: input.availableAt,
    },
    update: {},
  });
}

async function scheduleReminder(
  tx: TenantTx,
  tenantId: string,
  appointment: NotificationAppointment,
  recipient: Prisma.InputJsonObject,
): Promise<void> {
  if (appointment.tenant.reminderLeadMin <= 0) return;
  const availableAt = new Date(appointment.startsAt.getTime() - appointment.tenant.reminderLeadMin * 60_000);
  if (availableAt <= new Date()) return;
  await putOutbox(tx, {
    tenantId,
    appointmentId: appointment.id,
    event: "appointment_reminder",
    dedupeKey: `appointment:${appointment.id}:reminder:${appointment.startsAt.toISOString()}`,
    recipient,
    payload: appointmentPayload(appointment),
    availableAt,
  });
}

export async function enqueueAppointmentConfirmed(
  tx: TenantTx,
  tenantId: string,
  appointmentId: string,
  manageToken?: string | null,
): Promise<void> {
  const appointment = await appointmentData(tx, tenantId, appointmentId);
  if (!appointment) return;
  const recipient = recipientFor(appointment);
  if (!recipient) return;
  await putOutbox(tx, {
    tenantId,
    appointmentId,
    event: "appointment_confirmed",
    dedupeKey: `appointment:${appointmentId}:confirmed`,
    recipient,
    payload: appointmentPayload(appointment, manageToken ?? undefined),
  });
  await scheduleReminder(tx, tenantId, appointment, recipient);
}

export async function enqueueAppointmentRescheduled(
  tx: TenantTx,
  tenantId: string,
  appointmentId: string,
): Promise<void> {
  await tx.notificationOutbox.updateMany({
    where: {
      tenantId,
      appointmentId,
      event: "appointment_reminder",
      status: { in: ["pending", "processing"] },
    },
    data: { status: "canceled", lockedAt: null, lockedBy: null },
  });
  const appointment = await appointmentData(tx, tenantId, appointmentId);
  if (!appointment) return;
  const recipient = recipientFor(appointment);
  if (!recipient) return;
  await putOutbox(tx, {
    tenantId,
    appointmentId,
    event: "appointment_rescheduled",
    dedupeKey: `appointment:${appointmentId}:rescheduled:${appointment.startsAt.toISOString()}`,
    recipient,
    payload: appointmentPayload(appointment),
  });
  await scheduleReminder(tx, tenantId, appointment, recipient);
}

export async function enqueueAppointmentCanceled(
  tx: TenantTx,
  tenantId: string,
  appointmentId: string,
): Promise<void> {
  await tx.notificationOutbox.updateMany({
    where: {
      tenantId,
      appointmentId,
      event: "appointment_reminder",
      status: { in: ["pending", "processing"] },
    },
    data: { status: "canceled", lockedAt: null, lockedBy: null },
  });
  const appointment = await appointmentData(tx, tenantId, appointmentId);
  if (!appointment) return;
  const recipient = recipientFor(appointment);
  if (!recipient) return;
  await putOutbox(tx, {
    tenantId,
    appointmentId,
    event: "appointment_canceled",
    dedupeKey: `appointment:${appointmentId}:canceled`,
    recipient,
    payload: appointmentPayload(appointment),
  });
}

export async function enqueueManageLink(
  tx: TenantTx,
  tenantId: string,
  appointmentId: string,
  token: string,
): Promise<boolean> {
  const appointment = await appointmentData(tx, tenantId, appointmentId);
  if (!appointment || appointment.source !== "public") return false;
  const recipient = recipientFor(appointment);
  if (!recipient) return false;
  await putOutbox(tx, {
    tenantId,
    appointmentId,
    event: "manage_link",
    dedupeKey: `appointment:${appointmentId}:manage-link:${crypto.randomUUID()}`,
    recipient,
    payload: appointmentPayload(appointment, token),
  });
  return true;
}

export async function enqueueInvitationNotification(
  tx: TenantTx,
  input: { tenantId: string; invitationId: string; email: string; role: string; token: string },
): Promise<void> {
  const tenant = await tx.tenant.findUniqueOrThrow({
    where: { id: input.tenantId },
    select: { id: true, name: true, slug: true },
  });
  await putOutbox(tx, {
    tenantId: input.tenantId,
    invitationId: input.invitationId,
    event: "membership_invited",
    dedupeKey: `invitation:${input.invitationId}`,
    recipient: { email: input.email },
    payload: {
      tenant,
      invitation: { id: input.invitationId, email: input.email, role: input.role },
      acceptUrl: invitationUrl(input.token),
    },
  });
}
