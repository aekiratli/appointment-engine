# Architecture

## Purpose and boundaries

Appointment Engine is a headless scheduling service. It owns tenant-aware configuration, locations, services, bookable resources, customers, availability, and appointment lifecycle state.

It intentionally does not own user interfaces, billing, subscription plans, provider-specific notification templates, analytics, operator-specific legal documents, or customer identity verification workflows. It does own notification event scheduling, retry state, and signed webhook delivery.

## Runtime layers

1. Next.js route handlers expose management and public REST interfaces.
2. Zod schemas validate untrusted request data.
3. Domain services implement availability and appointment lifecycle behavior.
4. Pure scheduling modules operate on local-day minute ranges and UTC segments.
5. Prisma repositories execute tenant-scoped PostgreSQL transactions.
6. PostgreSQL RLS and exclusion constraints enforce isolation and resource occupancy.
7. A separate worker claims transactional outbox rows and delivers signed, idempotent webhook events.

## Trust boundaries

Management requests present a Supabase JWT. The JWT subject is resolved against a local membership row for the requested tenant. The tenant identifier in the URL never grants access by itself.

Public requests resolve an active tenant and location by slug. Public booking writes are rate-limited and require an idempotency key. Appointment management uses an opaque bearer token whose hash is stored with the appointment.

Tenant operations use `withTenant()`, which starts a transaction, switches to the restricted runtime database role, and sets a transaction-local tenant identifier. Repositories still include `tenantId` predicates, providing application and database enforcement independently.

## Scheduling model

- A location defines weekly opening windows and breaks.
- A resource may define narrower weekly windows and resource-specific breaks.
- Time off and active reservation segments subtract from those windows.
- Appointment items execute sequentially in `sortOrder`.
- Each item has exactly one resource and one materialized reservation segment.
- Time ranges are half-open: `[startsAt, endsAt)`. Adjacent segments may touch.
- PostgreSQL rejects overlapping active segments for the same resource.

Wall-clock dates and times are interpreted in the location's IANA timezone. Stored appointment and segment instants are UTC. Nonexistent local times during DST transitions are not offered.

## Consistency

Availability is advisory until the booking transaction commits. Every write recomputes availability from live data. The exclusion constraint closes the remaining race between concurrent transactions; the loser receives `slot_conflict`.

Public booking idempotency is transactionally coupled to appointment creation. Reusing a key with different input is rejected.

Appointment confirmations, reschedules, cancellations, reminders, recovered management links, and membership invitations are written to `notification_outbox` in the same transaction as the state change. Workers claim rows with `FOR UPDATE SKIP LOCKED`, retry transient failures with exponential backoff, and redact action-link payloads after successful delivery.
