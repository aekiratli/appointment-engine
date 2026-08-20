import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  // Client generation and production builds do not need a live database.
  // Migration commands should provide DIRECT_URL explicitly.
  datasource: { url: process.env.DIRECT_URL ?? "postgresql://invalid:invalid@localhost:5432/invalid" },
});
