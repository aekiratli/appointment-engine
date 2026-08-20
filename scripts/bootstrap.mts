import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const databaseUrl = process.env.DATABASE_URL;
const authId = process.env.BOOTSTRAP_AUTH_ID;
const tenantName = process.env.BOOTSTRAP_TENANT_NAME ?? "Example Organization";
const tenantSlug = process.env.BOOTSTRAP_TENANT_SLUG ?? "example";
const timezone = process.env.BOOTSTRAP_TIMEZONE ?? "UTC";
const locationName = process.env.BOOTSTRAP_LOCATION_NAME ?? "Main Location";
const locationSlug = process.env.BOOTSTRAP_LOCATION_SLUG ?? "main";

if (!databaseUrl || !authId) {
  throw new Error("DATABASE_URL and BOOTSTRAP_AUTH_ID are required.");
}

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
try {
  const tenant = await prisma.tenant.create({
    data: {
      name: tenantName,
      slug: tenantSlug,
      timezone,
      memberships: { create: { authId, role: "owner" } },
      locations: { create: { name: locationName, slug: locationSlug, timezone } },
    },
    include: { locations: true, memberships: true },
  });
  process.stdout.write(`${JSON.stringify(tenant, null, 2)}\n`);
} finally {
  await prisma.$disconnect();
}
