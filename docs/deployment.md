# Deployment Guide

## Requirements

- Node.js 22+
- PostgreSQL 17 with permission to install `btree_gist` and create/grant the restricted runtime role
- A Supabase project for management JWT verification
- TLS termination at the deployment edge

## Configuration

Copy `.env.example` and provide real values through the deployment platform's secret manager. Never commit environment files.

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Runtime PostgreSQL connection, usually pooled |
| `DIRECT_URL` | Direct PostgreSQL connection for migrations |
| `SUPABASE_URL` | Supabase project origin used for JWT issuer and JWKS discovery |
| `SUPABASE_JWT_AUDIENCE` | Expected JWT audience; defaults to `authenticated` |
| `CORS_ALLOWED_ORIGINS` | Comma-separated browser origin allowlist |
| `APP_ORIGIN` | Customer UI origin used to build management and invitation links |
| `NOTIFICATION_WEBHOOK_URL` | HTTPS receiver for notification events |
| `NOTIFICATION_WEBHOOK_SECRET` | HMAC secret, at least 32 characters |
| `NOTIFICATION_DATABASE_URL` | Optional cross-tenant worker database URL; defaults to `DATABASE_URL` |
| `NOTIFICATION_WORKER_BATCH_SIZE` | Claim batch size, 1-100; defaults to 25 |
| `NOTIFICATION_WORKER_POLL_MS` | Idle polling interval; defaults to 5000 |
| `MANAGE_TOKEN_TTL_MIN` | Public management-token lifetime; defaults to 30 days |
| `INVITATION_TTL_HOURS` | Membership invitation lifetime; defaults to 72 hours |

## Database deployment

Apply migrations before starting new application code:

```bash
npm ci
npm run db:deploy
npm run db:generate
```

The security migration creates `appointment_engine_app`, grants it to the migration user, and grants table privileges. Every tenant transaction switches to this non-owner role so RLS remains active.

If runtime and migration URLs use different database roles, a database administrator must grant the restricted role to the runtime login:

```sql
GRANT appointment_engine_app TO your_runtime_role;
```

Do not run `prisma migrate dev`, `prisma db push`, or destructive reset commands against production.

## Build and start

```bash
npm run build
npm start
```

The build produces a Next.js standalone server. Check:

- `GET /api/health/live` for process liveness;
- `GET /api/health/ready` for database readiness.

Run at least one notification worker as an independently supervised process:

```bash
npm run notifications:work
```

Use `npm run notifications:once` for scheduled/serverless execution. The worker database role must be able to claim outbox rows across tenants; use a narrowly scoped privileged role and never expose its URL to the web process or browser.

## Initial tenant

After creating the first user in Supabase, bootstrap the first owner membership:

```bash
BOOTSTRAP_AUTH_ID=<supabase-user-uuid> npm run db:bootstrap
```

Use the optional `BOOTSTRAP_*` variables from the script to choose tenant, location, slug, and timezone values.

## Operations

- Back up PostgreSQL using provider-native point-in-time recovery and periodic restore tests.
- Monitor 5xx, 409 `slot_conflict`, 429 rate-limit responses, failed notification outbox rows, database connection saturation, and migration failures.
- Keep application nodes time-synchronized.
- Treat logs as potentially sensitive; avoid request bodies and authorization headers.
- Rotate leaked credentials immediately and use repository security advisories for coordinated disclosure.
