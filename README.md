# Appointment Engine

[![CI](https://github.com/aekiratli/appointment-engine/actions/workflows/ci.yml/badge.svg)](https://github.com/aekiratli/appointment-engine/actions/workflows/ci.yml)
[![License: Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-blue.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D22-339933?logo=nodedotjs&logoColor=white)](package.json)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-17-4169E1?logo=postgresql&logoColor=white)](docker-compose.yml)

An open-source, standalone, headless scheduling service built with Next.js, PostgreSQL, Prisma, and Supabase JWT authentication.

Appointment Engine exposes scheduling capabilities as a REST API. It is designed to be self-hosted, embedded behind any web or mobile interface, and extended without a dependency on a specific brand or storefront.

## Included

- Multi-tenant and multi-location isolation
- Locations, services, resources, customers, schedules, breaks, and time off
- Timezone-aware availability and sequential multi-resource appointments
- Authenticated management REST API
- Rate-limited public catalog, availability, booking, cancellation, and rescheduling
- Idempotent public booking writes
- Transactional appointment/reminder outbox with signed webhook delivery and retries
- Tenant discovery, owner-managed memberships, and email-bound invitations
- PostgreSQL row-level security and database-enforced resource overlap protection
- Complete OpenAPI document at `/api/openapi.json`

Billing, notification-provider templates, analytics, user interfaces, and operator-specific legal documents are intentionally outside this service. The engine reliably emits customer-ready notification events; the configured webhook consumer delivers them through email, SMS, WhatsApp, or another channel.

## Local setup

```bash
cp .env.example .env
docker compose up -d
npm install
npm run db:deploy
npm run db:generate
```

Create the first tenant after obtaining a Supabase user UUID:

```bash
BOOTSTRAP_AUTH_ID=00000000-0000-0000-0000-000000000000 npm run db:bootstrap
```

Run the API:

```bash
npm run dev
```

Authenticated endpoints use `Authorization: Bearer <Supabase JWT>`. Public booking creation also requires an `Idempotency-Key` header. Its response contains a one-time `manageToken`; send that token as a bearer token to public appointment read, cancellation, and rescheduling endpoints.

Run notification delivery as a separate process after configuring `NOTIFICATION_WEBHOOK_URL` and a 32+ character `NOTIFICATION_WEBHOOK_SECRET`:

```bash
npm run notifications:work
```

The security migration creates the non-owner `appointment_engine_app` database role and grants it to the migration user. If `DATABASE_URL` and `DIRECT_URL` authenticate as different database roles, grant `appointment_engine_app` to the runtime role before starting the API. Tenant transactions switch to this role so row-level policies are enforced even when the connection owner is privileged.

## Principal endpoints

- `GET/PATCH /api/v1/tenants/{tenantId}`
- CRUD collections under `/api/v1/tenants/{tenantId}/{locations|services|resources|customers}`
- `GET/PUT /api/v1/tenants/{tenantId}/locations/{locationId}/schedules`
- `GET/POST /api/v1/tenants/{tenantId}/time-offs`
- `POST /api/v1/tenants/{tenantId}/availability`
- `GET/POST /api/v1/tenants/{tenantId}/appointments`
- `POST /api/v1/tenants/{tenantId}/appointments/{id}/{reschedule|cancel|status}`
- `GET/POST /api/v1/tenants/{tenantId}/{memberships|invitations}`
- `GET /api/v1/tenants/{tenantId}/notifications`
- `GET /api/v1/me/tenants`
- `POST /api/v1/invitations/{token}/accept`
- `GET /api/public/v1/{tenantSlug}/locations`
- `GET /api/public/v1/{tenantSlug}/{locationSlug}/catalog`
- `POST /api/public/v1/{tenantSlug}/{locationSlug}/{availability|bookings}`
- `GET /api/public/v1/{tenantSlug}/bookings/{id}`
- `POST /api/public/v1/{tenantSlug}/bookings/{id}/{cancel|reschedule}`
- `POST /api/public/v1/{tenantSlug}/bookings/{id}/manage-link`

## Verification

```bash
npm run check
```

Integration constraints require PostgreSQL. Start the provided container before applying migrations or exercising concurrent booking scenarios.

```bash
TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5433/appointment_engine npm run test:integration
```

## Documentation

- [API guide](docs/api.md)
- [Architecture](docs/architecture.md)
- [Security model](docs/security-model.md)
- [Deployment](docs/deployment.md)
- [Release process](docs/releasing.md)

The running service also publishes its OpenAPI document at `/api/openapi.json`.

## Contributing and support

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) before participating in project spaces. General support expectations are described in [SUPPORT.md](SUPPORT.md).

Do not disclose suspected vulnerabilities in a public issue. Follow the private process in [SECURITY.md](SECURITY.md).

Before publishing a fork or the initial public repository, complete the [open-source release checklist](docs/open-source-release-checklist.md).

## License

Licensed under the Apache License, Version 2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
