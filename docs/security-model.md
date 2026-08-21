# Security Model

## Protected assets

- tenant configuration and membership data;
- customer identity and contact data;
- schedules, time off, and appointment history;
- public appointment management credentials;
- database and JWT-verification credentials.

## Controls

- Supabase JWT signature, issuer, audience, and expiry validation
- Local membership and role authorization
- Explicit tenant predicates in operational queries
- Transaction-local PostgreSQL RLS context under a non-owner role
- Zod input validation
- Hashed opaque management tokens with timing-safe comparison
- Expiring management tokens and rate-limited, non-enumerating link recovery
- Email-bound, expiring membership invitation tokens stored only as hashes
- HMAC-SHA256 signed notification webhooks with idempotency keys
- Shared PostgreSQL-backed public rate limiting
- Transactional public idempotency records
- GiST exclusion constraint for resource overlap
- Soft deletion for operational records that require history
- UTC persistence and validated IANA timezone conversion

## Assumptions

- TLS is enforced by the deployment platform.
- Supabase and PostgreSQL administrator credentials remain private.
- The migration role is more privileged than the runtime transaction role.
- Reverse proxies provide trustworthy client IP headers and strip attacker-supplied copies.
- Integrators store public management tokens and notification webhook secrets securely.
- The notification worker uses a database role that can claim outbox rows across tenants.
- The operator establishes retention, privacy, consent, and deletion policies appropriate to its jurisdiction.

## Known boundaries

The service does not perform customer OTP verification, malware scanning, provider-specific email/SMS/WhatsApp rendering, payment processing, or end-user legal-consent rendering. It delivers signed customer and appointment data to the configured notification webhook; the receiving service owns channel consent, templates, provider credentials, and final delivery.

In-memory application checks are never treated as the final defense against concurrent booking. Database constraints remain mandatory.
