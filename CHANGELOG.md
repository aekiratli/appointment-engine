# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## Unreleased

### Added

- Open-source project governance, security, contribution, and release documentation.
- Complete OpenAPI coverage for management, public, identity, membership, and notification APIs.
- Transactional notification outbox, scheduled reminders, signed webhook worker, retries, and delivery status API.
- Expiring public management tokens and a non-enumerating management-link recovery flow.
- Tenant discovery, membership management, email-bound invitations, and invitation acceptance.
- Public booking route-level integration coverage and a PostgreSQL advisory-lock compatibility fix.

## 1.0.0 - 2026-08-20

### Added

- Multi-tenant and multi-location scheduling API.
- Supabase JWT authentication and membership-based authorization.
- Resource, service, customer, schedule, time-off, and appointment management.
- Public catalog, availability, booking, cancellation, and rescheduling endpoints.
- PostgreSQL row-level security and exclusion constraints for booking conflicts.
- Rate limiting, idempotency, OpenAPI output, and health endpoints.
