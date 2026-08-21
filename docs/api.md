# API Guide

The machine-readable OpenAPI 3.1 document is served from `GET /api/openapi.json`. This guide describes conventions that apply across endpoints.

## Management authentication

Send a Supabase access token:

```http
Authorization: Bearer <jwt>
```

Management paths contain a tenant UUID. The authenticated subject must have an active membership for that tenant. Configuration writes require manager or owner access; staff can use operational appointment and customer endpoints.

## Public booking

Public catalog and availability are scoped by tenant and location slugs. Creating a booking requires:

```http
Idempotency-Key: <unique value, 8-200 characters>
Content-Type: application/json
```

A first successful creation returns an opaque `manageToken`. Store it securely and send it as a bearer token when reading, canceling, or rescheduling that public appointment. The raw token is not stored and is not returned by later idempotent replays.

If the client loses that token, call `POST /api/public/v1/{tenantSlug}/bookings/{appointmentId}/manage-link`. The endpoint always returns `202` and sends a rotated, expiring link only to the contact already stored on the public booking.

## Identity and memberships

`GET /api/v1/me/tenants` discovers the active tenants and roles for the authenticated Supabase account. Owners can manage memberships and invitations below `/api/v1/tenants/{tenantId}`. Invitation acceptance requires an authenticated JWT whose email claim matches the normalized invitation email.

The raw invitation token is returned only when an invitation is first created and is also queued to the notification outbox. Store it with the same care as a password-reset token.

## Notification events

The outbox emits `appointment_confirmed`, `appointment_rescheduled`, `appointment_canceled`, `appointment_reminder`, `manage_link`, and `membership_invited`. Managers and owners can inspect delivery state through `GET /api/v1/tenants/{tenantId}/notifications`.

Webhook requests include an `Idempotency-Key` equal to the outbox id and `X-Appointment-Engine-Signature: sha256=<hex>`. Verify the HMAC over the exact raw request body before parsing it. Consumers must make processing idempotent.

## Response envelopes

Successful responses use:

```json
{
  "data": {},
  "meta": {}
}
```

`meta` is included only when needed, such as cursor pagination.

Errors use:

```json
{
  "error": {
    "code": "slot_conflict",
    "message": "The requested slot was just reserved.",
    "details": {}
  }
}
```

Clients should branch on `error.code`, not message text.

## Time and money

- API instants use offset-aware ISO 8601 and responses use UTC.
- Availability input uses a local `yyyy-MM-dd` date and `HH:mm` time for the selected location.
- Service durations are integer minutes.
- Decimal prices are serialized as strings; consumers must not use binary floating-point for accounting.

## Pagination

Collection endpoints accept `cursor` and `limit`. The maximum page size is 100. Use `meta.nextCursor` exactly as returned and do not derive it from sort fields.

## CORS

Set `CORS_ALLOWED_ORIGINS` to a comma-separated allowlist. Wildcard configuration is supported but is not recommended for management integrations.
