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
- Integrators store public management tokens securely.
- The operator establishes retention, privacy, consent, and deletion policies appropriate to its jurisdiction.

## Known boundaries

The service does not perform customer OTP verification, malware scanning, outbound notification delivery, payment processing, or end-user legal-consent rendering. Integrations that require those controls must implement them outside the engine.

In-memory application checks are never treated as the final defense against concurrent booking. Database constraints remain mandatory.
