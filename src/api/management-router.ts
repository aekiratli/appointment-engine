import { Prisma, type MemberRole } from "@prisma/client";
import Decimal from "decimal.js";
import type { TenantTx } from "@/lib/db";
import { ApiError } from "@/lib/errors";
import { cursorParams, empty, jsonBody, ok } from "@/lib/http";
import {
  appointmentCreateSchema,
  cancelSchema,
  customerCreateSchema,
  customerPatchSchema,
  locationCreateSchema,
  locationPatchSchema,
  invitationCreateSchema,
  membershipCreateSchema,
  membershipPatchSchema,
  resourceCreateSchema,
  resourcePatchSchema,
  scheduleReplaceSchema,
  serviceCreateSchema,
  servicePatchSchema,
  statusSchema,
  tenantPatchSchema,
  timeOffCreateSchema,
  availabilitySchema,
  rescheduleSchema,
} from "@/domain/schemas";
import { computeAvailability } from "@/domain/availability";
import {
  cancelAppointment,
  createAppointment,
  getAppointment,
  rescheduleAppointment,
  updateAppointmentStatus,
} from "@/domain/appointments";
import {
  createInvitation,
  createMembership,
  deactivateMembership,
  revokeInvitation,
  updateMembership,
} from "@/domain/memberships";

function requireManager(role: MemberRole): void {
  if (role === "staff") throw new ApiError(403, "forbidden", "Manager access is required.");
}

function requireOwner(role: MemberRole): void {
  if (role !== "owner") throw new ApiError(403, "forbidden", "Owner access is required.");
}

async function assertOwnedIds(
  tx: TenantTx,
  tenantId: string,
  kind: "location" | "service" | "resource",
  ids: string[],
): Promise<void> {
  const unique = [...new Set(ids)];
  const count = kind === "location"
    ? await tx.location.count({ where: { tenantId, id: { in: unique }, deletedAt: null } })
    : kind === "service"
      ? await tx.service.count({ where: { tenantId, id: { in: unique }, deletedAt: null } })
      : await tx.resource.count({ where: { tenantId, id: { in: unique }, deletedAt: null } });
  if (count !== unique.length) throw new ApiError(400, "bad_request", `One or more ${kind} ids do not belong to this tenant.`);
}

async function tenantRoute(request: Request, tx: TenantTx, tenantId: string, role: MemberRole): Promise<Response> {
  if (request.method === "GET") {
    const tenant = await tx.tenant.findUnique({ where: { id: tenantId } });
    if (!tenant) throw new ApiError(404, "not_found", "Tenant not found.");
    return ok(tenant);
  }
  if (request.method === "PATCH") {
    requireManager(role);
    const input = await jsonBody(request, tenantPatchSchema);
    return ok(await tx.tenant.update({ where: { id: tenantId }, data: input }));
  }
  throw new ApiError(405, "bad_request", "Method not allowed.");
}

async function locationsRoute(request: Request, tx: TenantTx, tenantId: string, role: MemberRole, id?: string): Promise<Response> {
  if (!id && request.method === "GET") {
    return ok(await tx.location.findMany({ where: { tenantId, deletedAt: null }, orderBy: [{ name: "asc" }, { id: "asc" }] }));
  }
  if (!id && request.method === "POST") {
    requireManager(role);
    const input = await jsonBody(request, locationCreateSchema);
    return ok(await tx.location.create({ data: { tenantId, ...input } }), { status: 201 });
  }
  if (!id) throw new ApiError(405, "bad_request", "Method not allowed.");
  const location = await tx.location.findFirst({ where: { id, tenantId, deletedAt: null } });
  if (!location) throw new ApiError(404, "not_found", "Location not found.");
  if (request.method === "GET") return ok(location);
  requireManager(role);
  if (request.method === "PATCH") {
    const input = await jsonBody(request, locationPatchSchema);
    return ok(await tx.location.update({ where: { id }, data: input }));
  }
  if (request.method === "DELETE") {
    await tx.location.update({ where: { id }, data: { isActive: false, deletedAt: new Date() } });
    return empty();
  }
  throw new ApiError(405, "bad_request", "Method not allowed.");
}

async function servicesRoute(request: Request, tx: TenantTx, tenantId: string, role: MemberRole, id?: string): Promise<Response> {
  if (!id && request.method === "GET") {
    const { cursor, take } = cursorParams(request);
    const rows = await tx.service.findMany({
      where: { tenantId, deletedAt: null },
      orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
      take: take + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      include: { locations: { select: { locationId: true } } },
    });
    const hasMore = rows.length > take;
    if (hasMore) rows.pop();
    return ok(rows, undefined, { nextCursor: hasMore ? rows.at(-1)?.id : null });
  }
  if (!id && request.method === "POST") {
    requireManager(role);
    const input = await jsonBody(request, serviceCreateSchema);
    await assertOwnedIds(tx, tenantId, "location", input.locationIds);
    const { locationIds, price, ...data } = input;
    const service = await tx.service.create({
      data: {
        tenantId,
        ...data,
        price: price ? new Decimal(price).toFixed(2) : null,
        locations: { create: locationIds.map((locationId) => ({ tenantId, locationId })) },
      },
      include: { locations: { select: { locationId: true } } },
    });
    return ok(service, { status: 201 });
  }
  if (!id) throw new ApiError(405, "bad_request", "Method not allowed.");
  const service = await tx.service.findFirst({
    where: { id, tenantId, deletedAt: null },
    include: { locations: { select: { locationId: true } } },
  });
  if (!service) throw new ApiError(404, "not_found", "Service not found.");
  if (request.method === "GET") return ok(service);
  requireManager(role);
  if (request.method === "PATCH") {
    const input = await jsonBody(request, servicePatchSchema);
    if (input.locationIds) await assertOwnedIds(tx, tenantId, "location", input.locationIds);
    const { locationIds, price, ...data } = input;
    if (locationIds) {
      await tx.locationService.deleteMany({ where: { tenantId, serviceId: id } });
      await tx.locationService.createMany({ data: locationIds.map((locationId) => ({ tenantId, locationId, serviceId: id })) });
    }
    return ok(await tx.service.update({
      where: { id },
      data: { ...data, ...(price !== undefined ? { price: price ? new Decimal(price).toFixed(2) : null } : {}) },
      include: { locations: { select: { locationId: true } } },
    }));
  }
  if (request.method === "DELETE") {
    await tx.service.update({ where: { id }, data: { isActive: false, deletedAt: new Date() } });
    return empty();
  }
  throw new ApiError(405, "bad_request", "Method not allowed.");
}

async function resourcesRoute(request: Request, tx: TenantTx, tenantId: string, role: MemberRole, id?: string): Promise<Response> {
  const include = { locations: { select: { locationId: true } }, services: { select: { serviceId: true } } };
  if (!id && request.method === "GET") {
    return ok(await tx.resource.findMany({ where: { tenantId, deletedAt: null }, orderBy: [{ sortOrder: "asc" }, { id: "asc" }], include }));
  }
  if (!id && request.method === "POST") {
    requireManager(role);
    const input = await jsonBody(request, resourceCreateSchema);
    await Promise.all([
      assertOwnedIds(tx, tenantId, "location", input.locationIds),
      assertOwnedIds(tx, tenantId, "service", input.serviceIds),
    ]);
    const { locationIds, serviceIds, ...data } = input;
    return ok(await tx.resource.create({
      data: {
        tenantId,
        ...data,
        locations: { create: locationIds.map((locationId) => ({ tenantId, locationId })) },
        services: { create: serviceIds.map((serviceId) => ({ tenantId, serviceId })) },
      },
      include,
    }), { status: 201 });
  }
  if (!id) throw new ApiError(405, "bad_request", "Method not allowed.");
  const resource = await tx.resource.findFirst({ where: { id, tenantId, deletedAt: null }, include });
  if (!resource) throw new ApiError(404, "not_found", "Resource not found.");
  if (request.method === "GET") return ok(resource);
  requireManager(role);
  if (request.method === "PATCH") {
    const input = await jsonBody(request, resourcePatchSchema);
    if (input.locationIds) await assertOwnedIds(tx, tenantId, "location", input.locationIds);
    if (input.serviceIds) await assertOwnedIds(tx, tenantId, "service", input.serviceIds);
    const { locationIds, serviceIds, ...data } = input;
    if (locationIds) {
      await tx.resourceLocation.deleteMany({ where: { tenantId, resourceId: id } });
      await tx.resourceLocation.createMany({ data: locationIds.map((locationId) => ({ tenantId, locationId, resourceId: id })) });
    }
    if (serviceIds) {
      await tx.resourceService.deleteMany({ where: { tenantId, resourceId: id } });
      await tx.resourceService.createMany({ data: serviceIds.map((serviceId) => ({ tenantId, serviceId, resourceId: id })) });
    }
    return ok(await tx.resource.update({ where: { id }, data, include }));
  }
  if (request.method === "DELETE") {
    await tx.resource.update({ where: { id }, data: { isActive: false, deletedAt: new Date() } });
    return empty();
  }
  throw new ApiError(405, "bad_request", "Method not allowed.");
}

async function customersRoute(request: Request, tx: TenantTx, tenantId: string, id?: string): Promise<Response> {
  if (!id && request.method === "GET") {
    const { cursor, take } = cursorParams(request);
    const rows = await tx.customer.findMany({
      where: { tenantId, deletedAt: null }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: take + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    const hasMore = rows.length > take;
    if (hasMore) rows.pop();
    return ok(rows, undefined, { nextCursor: hasMore ? rows.at(-1)?.id : null });
  }
  if (!id && request.method === "POST") {
    const input = await jsonBody(request, customerCreateSchema);
    return ok(await tx.customer.create({
      data: {
        tenantId, name: input.name, normalizedPhone: input.phone ?? null, email: input.email ?? null,
        metadata: input.metadata as Prisma.InputJsonValue,
      },
    }), { status: 201 });
  }
  if (!id) throw new ApiError(405, "bad_request", "Method not allowed.");
  const customer = await tx.customer.findFirst({ where: { id, tenantId, deletedAt: null } });
  if (!customer) throw new ApiError(404, "not_found", "Customer not found.");
  if (request.method === "GET") return ok(customer);
  if (request.method === "PATCH") {
    const input = await jsonBody(request, customerPatchSchema);
    const nextPhone = input.phone === undefined ? customer.normalizedPhone : input.phone;
    const nextEmail = input.email === undefined ? customer.email : input.email;
    if (!nextPhone && !nextEmail) throw new ApiError(400, "bad_request", "A customer must retain a phone or email.");
    const { phone, metadata, ...data } = input;
    return ok(await tx.customer.update({
      where: { id },
      data: {
        ...data,
        ...(phone !== undefined ? { normalizedPhone: phone } : {}),
        ...(metadata !== undefined ? { metadata: metadata as Prisma.InputJsonValue } : {}),
      },
    }));
  }
  if (request.method === "DELETE") {
    await tx.customer.update({ where: { id }, data: { deletedAt: new Date() } });
    return empty();
  }
  throw new ApiError(405, "bad_request", "Method not allowed.");
}

async function membershipsRoute(
  request: Request,
  tx: TenantTx,
  tenantId: string,
  role: MemberRole,
  id?: string,
): Promise<Response> {
  requireOwner(role);
  if (!id && request.method === "GET") {
    return ok(await tx.membership.findMany({
      where: { tenantId },
      orderBy: [{ isActive: "desc" }, { createdAt: "asc" }],
    }));
  }
  if (!id && request.method === "POST") {
    const input = await jsonBody(request, membershipCreateSchema);
    return ok(await createMembership(tx, tenantId, input), { status: 201 });
  }
  if (!id) throw new ApiError(405, "bad_request", "Method not allowed.");
  if (request.method === "PATCH") {
    return ok(await updateMembership(tx, tenantId, id, await jsonBody(request, membershipPatchSchema)));
  }
  if (request.method === "DELETE") {
    await deactivateMembership(tx, tenantId, id);
    return empty();
  }
  throw new ApiError(405, "bad_request", "Method not allowed.");
}

async function invitationsRoute(
  request: Request,
  tx: TenantTx,
  tenantId: string,
  role: MemberRole,
  actorAuthId: string,
  id?: string,
): Promise<Response> {
  requireOwner(role);
  if (!id && request.method === "GET") {
    return ok(await tx.membershipInvitation.findMany({
      where: { tenantId },
      omit: { tokenHash: true },
      orderBy: { createdAt: "desc" },
    }));
  }
  if (!id && request.method === "POST") {
    const input = await jsonBody(request, invitationCreateSchema);
    return ok(await createInvitation(tx, tenantId, actorAuthId, input), { status: 201 });
  }
  if (id && request.method === "DELETE") {
    await revokeInvitation(tx, tenantId, id);
    return empty();
  }
  throw new ApiError(405, "bad_request", "Method not allowed.");
}

async function notificationsRoute(
  request: Request,
  tx: TenantTx,
  tenantId: string,
  role: MemberRole,
): Promise<Response> {
  requireManager(role);
  if (request.method !== "GET") throw new ApiError(405, "bad_request", "Method not allowed.");
  const url = new URL(request.url);
  const status = url.searchParams.get("status");
  const event = url.searchParams.get("event");
  const statuses = new Set(["pending", "processing", "delivered", "failed", "canceled"]);
  const events = new Set([
    "appointment_confirmed", "appointment_rescheduled", "appointment_canceled",
    "appointment_reminder", "manage_link", "membership_invited",
  ]);
  if (status && !statuses.has(status)) throw new ApiError(400, "bad_request", "Invalid notification status.");
  if (event && !events.has(event)) throw new ApiError(400, "bad_request", "Invalid notification event.");
  const { cursor, take } = cursorParams(request);
  const rows = await tx.notificationOutbox.findMany({
    where: {
      tenantId,
      ...(status ? { status: status as never } : {}),
      ...(event ? { event: event as never } : {}),
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: take + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    select: {
      id: true, appointmentId: true, invitationId: true, event: true, status: true,
      availableAt: true, attempts: true, maxAttempts: true, deliveredAt: true,
      lastError: true, createdAt: true, updatedAt: true,
    },
  });
  const hasMore = rows.length > take;
  if (hasMore) rows.pop();
  return ok(rows, undefined, { nextCursor: hasMore ? rows.at(-1)?.id : null });
}

async function schedulesRoute(request: Request, tx: TenantTx, tenantId: string, role: MemberRole, locationId: string): Promise<Response> {
  const location = await tx.location.findFirst({ where: { id: locationId, tenantId, deletedAt: null }, select: { id: true } });
  if (!location) throw new ApiError(404, "not_found", "Location not found.");
  if (request.method === "GET") {
    return ok(await tx.weeklySchedule.findMany({
      where: { tenantId, locationId },
      orderBy: [{ resourceId: "asc" }, { weekday: "asc" }],
      include: { breaks: true },
    }));
  }
  if (request.method === "PUT") {
    requireManager(role);
    const input = await jsonBody(request, scheduleReplaceSchema);
    if (input.resourceId) {
      await assertOwnedIds(tx, tenantId, "resource", [input.resourceId]);
      const linked = await tx.resourceLocation.count({ where: { tenantId, resourceId: input.resourceId, locationId } });
      if (!linked) throw new ApiError(400, "bad_request", "The resource is not assigned to this location.");
    }
    await tx.weeklySchedule.deleteMany({ where: { tenantId, locationId, resourceId: input.resourceId } });
    for (const day of input.days) {
      await tx.weeklySchedule.create({
        data: {
          tenantId, locationId, resourceId: input.resourceId, weekday: day.weekday,
          startTime: day.startTime, endTime: day.endTime, isClosed: day.isClosed,
          breaks: { create: day.breaks.map((item) => ({ tenantId, ...item })) },
        },
      });
    }
    return ok(await tx.weeklySchedule.findMany({
      where: { tenantId, locationId, resourceId: input.resourceId }, include: { breaks: true },
    }));
  }
  throw new ApiError(405, "bad_request", "Method not allowed.");
}

async function timeOffRoute(request: Request, tx: TenantTx, tenantId: string, role: MemberRole, id?: string): Promise<Response> {
  if (!id && request.method === "GET") {
    return ok(await tx.timeOff.findMany({ where: { tenantId }, orderBy: { startsAt: "asc" } }));
  }
  requireManager(role);
  if (!id && request.method === "POST") {
    const input = await jsonBody(request, timeOffCreateSchema);
    await assertOwnedIds(tx, tenantId, "resource", [input.resourceId]);
    if (input.locationId) {
      await assertOwnedIds(tx, tenantId, "location", [input.locationId]);
      const linked = await tx.resourceLocation.count({
        where: { tenantId, resourceId: input.resourceId, locationId: input.locationId },
      });
      if (!linked) throw new ApiError(400, "bad_request", "The resource is not assigned to this location.");
    }
    return ok(await tx.timeOff.create({
      data: {
        tenantId, resourceId: input.resourceId, locationId: input.locationId ?? null,
        startsAt: new Date(input.startsAt), endsAt: new Date(input.endsAt), reason: input.reason ?? null,
      },
    }), { status: 201 });
  }
  if (id && request.method === "DELETE") {
    const result = await tx.timeOff.deleteMany({ where: { id, tenantId } });
    if (!result.count) throw new ApiError(404, "not_found", "Time off not found.");
    return empty();
  }
  throw new ApiError(405, "bad_request", "Method not allowed.");
}

async function appointmentsRoute(request: Request, tx: TenantTx, tenantId: string, path: string[]): Promise<Response> {
  const id = path[1];
  const action = path[2];
  if (!id && request.method === "GET") {
    const url = new URL(request.url);
    const { cursor, take } = cursorParams(request);
    const start = url.searchParams.get("start");
    const end = url.searchParams.get("end");
    const locationId = url.searchParams.get("locationId");
    const status = url.searchParams.get("status");
    const allowedStatuses = new Set(["confirmed", "completed", "no_show", "canceled"]);
    if (status && !allowedStatuses.has(status)) throw new ApiError(400, "bad_request", "Invalid appointment status.");
    if ((start && Number.isNaN(Date.parse(start))) || (end && Number.isNaN(Date.parse(end)))) {
      throw new ApiError(400, "bad_request", "Invalid appointment date range.");
    }
    const rows = await tx.appointment.findMany({
      where: {
        tenantId,
        ...(locationId ? { locationId } : {}),
        ...(start || end ? { startsAt: { ...(start ? { gte: new Date(start) } : {}), ...(end ? { lt: new Date(end) } : {}) } } : {}),
        ...(status ? { status: status as never } : {}),
      },
      orderBy: [{ startsAt: "desc" }, { id: "desc" }], take: take + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      omit: { manageTokenHash: true },
      include: { items: { orderBy: { sortOrder: "asc" } }, customer: true, location: true },
    });
    const hasMore = rows.length > take;
    if (hasMore) rows.pop();
    return ok(rows, undefined, { nextCursor: hasMore ? rows.at(-1)?.id : null });
  }
  if (!id && request.method === "POST") {
    const input = await jsonBody(request, appointmentCreateSchema);
    const result = await createAppointment(tx, tenantId, input, { ignoreLeadTime: input.source === "management" });
    return ok(result.appointment, { status: 201 });
  }
  if (!id) throw new ApiError(405, "bad_request", "Method not allowed.");
  if (!action && request.method === "GET") return ok(await getAppointment(tx, tenantId, id));
  if (action === "reschedule" && request.method === "POST") {
    const input = await jsonBody(request, rescheduleSchema);
    return ok(await rescheduleAppointment(tx, tenantId, id, input.date, input.time));
  }
  if (action === "cancel" && request.method === "POST") {
    const input = await jsonBody(request, cancelSchema);
    return ok(await cancelAppointment(tx, tenantId, id, input.reason));
  }
  if (action === "status" && request.method === "POST") {
    const input = await jsonBody(request, statusSchema);
    return ok(await updateAppointmentStatus(tx, tenantId, id, input.status));
  }
  throw new ApiError(405, "bad_request", "Method not allowed.");
}

export async function managementRouter(
  request: Request,
  tx: TenantTx,
  tenantId: string,
  role: MemberRole,
  actorAuthId: string,
  path: string[],
): Promise<Response> {
  if (!path.length) return tenantRoute(request, tx, tenantId, role);
  if (path[0] === "locations" && path[2] === "schedules" && path[1]) {
    return schedulesRoute(request, tx, tenantId, role, path[1]);
  }
  if (path[0] === "locations") return locationsRoute(request, tx, tenantId, role, path[1]);
  if (path[0] === "services") return servicesRoute(request, tx, tenantId, role, path[1]);
  if (path[0] === "resources") return resourcesRoute(request, tx, tenantId, role, path[1]);
  if (path[0] === "customers") return customersRoute(request, tx, tenantId, path[1]);
  if (path[0] === "memberships") return membershipsRoute(request, tx, tenantId, role, path[1]);
  if (path[0] === "invitations") return invitationsRoute(request, tx, tenantId, role, actorAuthId, path[1]);
  if (path[0] === "notifications") return notificationsRoute(request, tx, tenantId, role);
  if (path[0] === "time-offs") return timeOffRoute(request, tx, tenantId, role, path[1]);
  if (path[0] === "availability" && request.method === "POST") {
    return ok(await computeAvailability(tx, tenantId, await jsonBody(request, availabilitySchema)));
  }
  if (path[0] === "appointments") return appointmentsRoute(request, tx, tenantId, path);
  throw new ApiError(404, "not_found", "Endpoint not found.");
}
