import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const databaseUrl = process.env.TEST_DATABASE_URL;
vi.mock("server-only", () => ({}));
const suite = databaseUrl ? describe : describe.skip;
let prisma: PrismaClient;

suite("database scheduling guarantees", () => {
  beforeAll(async () => {
    prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl! }) });
    await prisma.$executeRawUnsafe("TRUNCATE tenants CASCADE");
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it("enforces tenant RLS after switching to the runtime role", async () => {
    const first = await prisma.tenant.create({ data: { name: "First", slug: `first-${randomUUID()}` } });
    const second = await prisma.tenant.create({ data: { name: "Second", slug: `second-${randomUUID()}` } });
    await prisma.customer.createMany({ data: [
      { tenantId: first.id, name: "A", normalizedPhone: "+12025550101" },
      { tenantId: second.id, name: "B", normalizedPhone: "+12025550102" },
    ] });

    const visible = await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL ROLE appointment_engine_app");
      await tx.$executeRaw`SELECT set_config('app.tenant_id', ${first.id}, true)`;
      return tx.customer.findMany({ select: { tenantId: true } });
    });
    expect(visible).toEqual([{ tenantId: first.id }]);
  });

  it("allows only one concurrent segment for the same resource and range", async () => {
    const tenant = await prisma.tenant.create({ data: { name: "Concurrency", slug: `concurrency-${randomUUID()}` } });
    const location = await prisma.location.create({ data: { tenantId: tenant.id, name: "Main", slug: "main", timezone: "UTC" } });
    const resource = await prisma.resource.create({ data: { tenantId: tenant.id, name: "Resource" } });
    const service = await prisma.service.create({ data: { tenantId: tenant.id, name: "Service", durationMin: 60 } });

    const createCandidate = async () => {
      const appointment = await prisma.appointment.create({
        data: {
          tenantId: tenant.id, locationId: location.id,
          startsAt: new Date("2030-01-01T10:00:00Z"), endsAt: new Date("2030-01-01T11:00:00Z"),
        },
      });
      const item = await prisma.appointmentItem.create({
        data: {
          tenantId: tenant.id, appointmentId: appointment.id, serviceId: service.id, resourceId: resource.id,
          sortOrder: 0, serviceName: service.name, durationMin: 60,
        },
      });
      return { appointment, item };
    };
    const [first, second] = await Promise.all([createCandidate(), createCandidate()]);
    const writes = await Promise.allSettled([first, second].map(({ appointment, item }) =>
      prisma.reservationSegment.create({
        data: {
          tenantId: tenant.id, locationId: location.id, resourceId: resource.id,
          appointmentId: appointment.id, appointmentItemId: item.id,
          startsAt: new Date("2030-01-01T10:00:00Z"), endsAt: new Date("2030-01-01T11:00:00Z"),
        },
      }),
    ));
    expect(writes.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(writes.filter((result) => result.status === "rejected")).toHaveLength(1);
  });

  it("runs the public booking, notification, recovery, reschedule, and cancellation flow", async () => {
    process.env.DATABASE_URL = databaseUrl;
    process.env.SUPABASE_URL ??= "https://example.supabase.co";
    process.env.APP_ORIGIN ??= "https://booking.example.test";
    const [{ publicRouter }, { withTenant }] = await Promise.all([
      import("@/api/public-router"),
      import("@/lib/db"),
    ]);
    const suffix = randomUUID();
    const tenant = await prisma.tenant.create({
      data: { name: "Public flow", slug: `public-${suffix}`, reminderLeadMin: 60 },
    });
    const location = await prisma.location.create({
      data: { tenantId: tenant.id, name: "Main", slug: "main", timezone: "UTC" },
    });
    const service = await prisma.service.create({
      data: { tenantId: tenant.id, name: "Consultation", durationMin: 60 },
    });
    const resource = await prisma.resource.create({
      data: { tenantId: tenant.id, name: "Ada" },
    });
    await prisma.locationService.create({ data: { tenantId: tenant.id, locationId: location.id, serviceId: service.id } });
    await prisma.resourceLocation.create({ data: { tenantId: tenant.id, locationId: location.id, resourceId: resource.id } });
    await prisma.resourceService.create({ data: { tenantId: tenant.id, resourceId: resource.id, serviceId: service.id } });
    await prisma.weeklySchedule.createMany({ data: [
      { tenantId: tenant.id, locationId: location.id, weekday: "mon", startTime: "09:00", endTime: "17:00" },
      { tenantId: tenant.id, locationId: location.id, weekday: "tue", startTime: "09:00", endTime: "17:00" },
    ] });

    const call = (request: Request, path: string[]) => withTenant(
      tenant.id,
      (tx) => publicRouter(request, tx, tenant.id, tenant.slug, path),
    );
    const commonHeaders = { "content-type": "application/json", "x-forwarded-for": `test-${suffix}` };
    const availabilityResponse = await call(new Request(
      `http://localhost/api/public/v1/${tenant.slug}/main/availability`,
      { method: "POST", headers: commonHeaders, body: JSON.stringify({ date: "2030-01-07", items: [{ serviceId: service.id }] }) },
    ), ["main", "availability"]);
    expect(availabilityResponse.status).toBe(200);
    const availability = await availabilityResponse.json() as { data: { slots: { time: string }[] } };
    expect(availability.data.slots.length).toBeGreaterThan(0);

    const bookingResponse = await call(new Request(
      `http://localhost/api/public/v1/${tenant.slug}/main/bookings`,
      {
        method: "POST",
        headers: { ...commonHeaders, "idempotency-key": `booking-${suffix}` },
        body: JSON.stringify({
          date: "2030-01-07",
          time: availability.data.slots[0].time,
          items: [{ serviceId: service.id }],
          customer: { name: "Ada", email: "ada@example.com" },
        }),
      },
    ), ["main", "bookings"]);
    expect(bookingResponse.status).toBe(201);
    const booking = await bookingResponse.json() as { data: { appointment: { id: string }; manageToken: string } };
    expect(booking.data.manageToken).toBeTruthy();
    expect(await prisma.notificationOutbox.count({
      where: { appointmentId: booking.data.appointment.id, event: { in: ["appointment_confirmed", "appointment_reminder"] } },
    })).toBe(2);

    const readResponse = await call(new Request(
      `http://localhost/api/public/v1/${tenant.slug}/bookings/${booking.data.appointment.id}`,
      { headers: { ...commonHeaders, authorization: `Bearer ${booking.data.manageToken}` } },
    ), ["bookings", booking.data.appointment.id]);
    expect(readResponse.status).toBe(200);

    const recoveryResponse = await call(new Request(
      `http://localhost/api/public/v1/${tenant.slug}/bookings/${booking.data.appointment.id}/manage-link`,
      { method: "POST", headers: commonHeaders },
    ), ["bookings", booking.data.appointment.id, "manage-link"]);
    expect(recoveryResponse.status).toBe(202);
    const recovery = await prisma.notificationOutbox.findFirstOrThrow({
      where: { appointmentId: booking.data.appointment.id, event: "manage_link" },
      orderBy: { createdAt: "desc" },
    });
    const manageUrl = (recovery.payload as { manageUrl: string }).manageUrl;
    const recoveredToken = new URL(manageUrl).searchParams.get("token");
    expect(recoveredToken).toBeTruthy();

    const rescheduleResponse = await call(new Request(
      `http://localhost/api/public/v1/${tenant.slug}/bookings/${booking.data.appointment.id}/reschedule`,
      {
        method: "POST", headers: { ...commonHeaders, authorization: `Bearer ${recoveredToken}` },
        body: JSON.stringify({ date: "2030-01-08", time: "09:00" }),
      },
    ), ["bookings", booking.data.appointment.id, "reschedule"]);
    expect(rescheduleResponse.status).toBe(200);

    const cancelResponse = await call(new Request(
      `http://localhost/api/public/v1/${tenant.slug}/bookings/${booking.data.appointment.id}/cancel`,
      {
        method: "POST", headers: { ...commonHeaders, authorization: `Bearer ${recoveredToken}` },
        body: JSON.stringify({ reason: "Changed plans" }),
      },
    ), ["bookings", booking.data.appointment.id, "cancel"]);
    expect(cancelResponse.status).toBe(200);
    expect(await prisma.notificationOutbox.count({
      where: { appointmentId: booking.data.appointment.id, event: { in: ["appointment_rescheduled", "appointment_canceled"] } },
    })).toBe(2);
    expect(await prisma.notificationOutbox.count({
      where: { appointmentId: booking.data.appointment.id, event: "appointment_reminder", status: "pending" },
    })).toBe(0);

    const { runNotificationBatch } = await import("@/notifications/worker");
    const fetcher = vi.fn(async () => new Response(null, { status: 204 })) as unknown as typeof fetch;
    const delivery = await runNotificationBatch(prisma, {
      webhookUrl: "https://notify.example.test/events",
      webhookSecret: "s".repeat(32),
      workerId: `integration-${suffix}`,
      batchSize: 20,
      fetcher,
    });
    expect(delivery.delivered).toBeGreaterThanOrEqual(4);
    expect(fetcher).toHaveBeenCalled();
    const deliveredManageLink = await prisma.notificationOutbox.findUniqueOrThrow({ where: { id: recovery.id } });
    expect(deliveredManageLink.status).toBe("delivered");
    expect(deliveredManageLink.payload).toEqual({ redactedAfterDelivery: true });
  }, 20_000);

  it("creates and accepts invitations while protecting the last owner", async () => {
    process.env.DATABASE_URL = databaseUrl;
    process.env.SUPABASE_URL ??= "https://example.supabase.co";
    process.env.APP_ORIGIN ??= "https://booking.example.test";
    const [{ managementRouter }, { acceptInvitation }, { withTenant }] = await Promise.all([
      import("@/api/management-router"),
      import("@/domain/memberships"),
      import("@/lib/db"),
    ]);
    const ownerAuthId = randomUUID();
    const invitedAuthId = randomUUID();
    const suffix = randomUUID();
    const email = `invited-${suffix}@example.com`;
    const tenant = await prisma.tenant.create({
      data: {
        name: "Membership flow",
        slug: `members-${suffix}`,
        memberships: { create: { authId: ownerAuthId, email: `owner-${suffix}@example.com`, role: "owner" } },
      },
      include: { memberships: true },
    });
    const ownerMembership = tenant.memberships[0];
    const invitationResponse = await withTenant(tenant.id, (tx) => managementRouter(
      new Request(`http://localhost/api/v1/tenants/${tenant.id}/invitations`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, role: "staff" }),
      }),
      tx,
      tenant.id,
      "owner",
      ownerAuthId,
      ["invitations"],
    ));
    expect(invitationResponse.status).toBe(201);
    const invitation = await invitationResponse.json() as { data: { inviteToken: string } };
    const accepted = await acceptInvitation(invitation.data.inviteToken, { authId: invitedAuthId, email });
    expect(accepted.membership).toMatchObject({ authId: invitedAuthId, email, role: "staff", isActive: true });

    await expect(withTenant(tenant.id, (tx) => managementRouter(
      new Request(`http://localhost/api/v1/tenants/${tenant.id}/memberships/${ownerMembership.id}`, { method: "DELETE" }),
      tx,
      tenant.id,
      "owner",
      ownerAuthId,
      ["memberships", ownerMembership.id],
    ))).rejects.toMatchObject({ code: "conflict" });
  }, 20_000);
});
