import { z } from "zod";

const optionalUrl = z.preprocess((value) => value === "" ? undefined : value, z.url().optional());
const optionalSecret = z.preprocess((value) => value === "" ? undefined : value, z.string().min(32).optional());

const serverEnvSchema = z.object({
  DATABASE_URL: z.string().url(),
  SUPABASE_URL: z.string().url(),
  SUPABASE_JWT_AUDIENCE: z.string().default("authenticated"),
  CORS_ALLOWED_ORIGINS: z.string().default(""),
  APP_ORIGIN: z.string().url().default("http://localhost:3000"),
  NOTIFICATION_WEBHOOK_URL: optionalUrl,
  NOTIFICATION_WEBHOOK_SECRET: optionalSecret,
  MANAGE_TOKEN_TTL_MIN: z.coerce.number().int().min(5).max(525_600).default(43_200),
  INVITATION_TTL_HOURS: z.coerce.number().int().min(1).max(720).default(72),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

let cached: ServerEnv | undefined;

export function serverEnv(): ServerEnv {
  cached ??= serverEnvSchema.parse(process.env);
  return cached;
}
