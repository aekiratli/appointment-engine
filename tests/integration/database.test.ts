import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const databaseUrl = process.env.TEST_DATABASE_URL;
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
});
