import type { TenantTx } from "@/lib/db";
import { ApiError } from "@/lib/errors";
import { jsonBody, ok } from "@/lib/http";
import { withIdempotency } from "@/lib/idempotency";
import { clientAddress, enforceRateLimit } from "@/lib/rate-limit";
import { computeAvailability } from "@/domain/availability";
import {
  assertManageToken,
  cancelAppointment,
  createAppointment,
  getAppointment,
  requestManageLink,
  rescheduleAppointment,
} from "@/domain/appointments";
import {
  cancelSchema,
  publicAppointmentCreateSchema,
  rescheduleSchema,
} from "@/domain/schemas";

function bearer(request: Request): string {
  const value = request.headers.get("authorization");
  if (!value?.startsWith("Bearer ")) throw new ApiError(404, "not_found", "Appointment not found.");
  return value.slice(7);
}

async function locationBySlug(tx: TenantTx, tenantId: string, slug: string) {
  const location = await tx.location.findFirst({
    where: { tenantId, slug, deletedAt: null, isActive: true },
    select: { id: true, name: true, slug: true, timezone: true, address: true },
  });
  if (!location) throw new ApiError(404, "not_found", "Location not found.");
  return location;
}

async function publicAppointmentRoute(
  request: Request,
  tx: TenantTx,
  tenantId: string,
  path: string[],
): Promise<Response> {
  const appointmentId = path[1];
  if (!appointmentId) throw new ApiError(404, "not_found", "Endpoint not found.");
  if (path[2] === "manage-link" && request.method === "POST") {
    const address = clientAddress(request);
    await enforceRateLimit(`public-manage-link:${tenantId}:${address}`, 5, 3600);
    await enforceRateLimit(`public-manage-link-appointment:${tenantId}:${appointmentId}`, 3, 3600);
    await requestManageLink(tx, tenantId, appointmentId);
    return ok({ accepted: true }, { status: 202 });
  }
  await enforceRateLimit(`public-manage:${tenantId}:${clientAddress(request)}`, 60, 60);
  await assertManageToken(tx, tenantId, appointmentId, bearer(request));
  if (path.length === 2 && request.method === "GET") return ok(await getAppointment(tx, tenantId, appointmentId));
  if (path[2] === "cancel" && request.method === "POST") {
    const input = await jsonBody(request, cancelSchema);
    return ok(await cancelAppointment(tx, tenantId, appointmentId, input.reason, { enforceCancelLimit: true }));
  }
  if (path[2] === "reschedule" && request.method === "POST") {
    const input = await jsonBody(request, rescheduleSchema);
    return ok(await rescheduleAppointment(tx, tenantId, appointmentId, input.date, input.time, {
      enforceCancelLimit: true,
      publicOnly: true,
    }));
  }
  throw new ApiError(405, "bad_request", "Method not allowed.");
}

export async function publicRouter(
  request: Request,
  tx: TenantTx,
  tenantId: string,
  tenantSlug: string,
  path: string[],
): Promise<Response> {
  const address = clientAddress(request);
  if (path[0] === "bookings") return publicAppointmentRoute(request, tx, tenantId, path);
  if (path[0] === "locations" && path.length === 1 && request.method === "GET") {
    await enforceRateLimit(`public-list:${tenantId}:${address}`, 120, 60);
    return ok(await tx.location.findMany({
      where: { tenantId, deletedAt: null, isActive: true },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      select: { id: true, name: true, slug: true, timezone: true, address: true },
    }));
  }

  const locationSlug = path[0];
  if (!locationSlug) throw new ApiError(404, "not_found", "Endpoint not found.");
  const location = await locationBySlug(tx, tenantId, locationSlug);
  if (path[1] === "catalog" && request.method === "GET") {
    await enforceRateLimit(`public-catalog:${tenantId}:${address}`, 120, 60);
    const [services, resources] = await Promise.all([
      tx.service.findMany({
        where: {
          tenantId, deletedAt: null, isActive: true, publicBooking: true,
          locations: { some: { tenantId, locationId: location.id } },
        },
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
        select: { id: true, name: true, description: true, durationMin: true, price: true },
      }),
      tx.resource.findMany({
        where: {
          tenantId, deletedAt: null, isActive: true, publicBooking: true,
          locations: { some: { tenantId, locationId: location.id } },
        },
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
        select: { id: true, name: true, description: true, services: { where: { tenantId }, select: { serviceId: true } } },
      }),
    ]);
    return ok({ location, services, resources });
  }
  if (path[1] === "availability" && request.method === "POST") {
    await enforceRateLimit(`public-availability:${tenantId}:${address}`, 60, 60);
    const body = await request.json().catch(() => { throw new ApiError(400, "bad_request", "A JSON request body is required."); });
    const schema = publicAppointmentCreateSchema.pick({ date: true, items: true });
    const input = schema.parse(body);
    return ok(await computeAvailability(tx, tenantId, { locationId: location.id, ...input }, { publicOnly: true }));
  }
  if (path[1] === "bookings" && request.method === "POST") {
    await enforceRateLimit(`public-book:${tenantId}:${address}`, 10, 60);
    const input = await jsonBody(request, publicAppointmentCreateSchema);
    if (input.customer.phone) {
      await enforceRateLimit(`public-book-phone:${tenantId}:${input.customer.phone}`, 5, 3600);
    }
    const key = request.headers.get("idempotency-key");
    if (!key) throw new ApiError(400, "bad_request", "Idempotency-Key is required.");
    const result = await withIdempotency(
      tx,
      tenantId,
      `${tenantSlug}:${location.slug}:bookings`,
      key,
      input,
      async () => createAppointment(tx, tenantId, {
          ...input,
          locationId: location.id,
          source: "public",
        }, { publicOnly: true, issueManageToken: true }),
      // The management credential is intentionally returned only on the first
      // successful request and is never persisted in plaintext.
      { persistedValue: (value) => ({ ...value, manageToken: null }) },
    );
    return ok(result.value, { status: result.replayed ? 200 : 201, headers: { "Idempotency-Replayed": String(result.replayed) } });
  }
  throw new ApiError(404, "not_found", "Endpoint not found.");
}
