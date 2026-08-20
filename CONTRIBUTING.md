# Contributing

Thank you for helping improve Appointment Engine. Contributions of code, tests, documentation, issue reports, and design feedback are welcome.

By participating, you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md). Do not report security vulnerabilities in public issues; follow [SECURITY.md](SECURITY.md) instead.

## Before opening an issue

- Search existing issues and discussions first.
- Use a minimal reproduction for defects.
- Include the application version, Node.js version, PostgreSQL version, request shape with secrets removed, expected behavior, and actual behavior.
- Propose substantial API, schema, authorization, or scheduling-policy changes in an issue before implementing them.

## Development setup

Requirements:

- Node.js 22 or newer
- npm 10 or newer
- PostgreSQL 17 for migrations and integration tests
- A Supabase project only when exercising authenticated HTTP endpoints

```bash
cp .env.example .env
docker compose up -d
npm ci
npm run db:deploy
npm run db:generate
npm run check
```

Use `npm run db:migrate -- --name descriptive_name` to create schema migrations. Never rewrite a migration that may have been applied by another contributor. PostgreSQL-specific constraints and RLS policies must be delivered in the same change as the schema that depends on them.

Run database integration tests explicitly:

```bash
TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5433/appointment_engine npm run test:integration
```

## Engineering requirements

- Keep tenant filtering explicit in every operational query and preserve the transaction-local RLS context.
- Store instants in UTC and interpret wall-clock input in the location timezone.
- Keep scheduling calculations pure where possible and cover boundary behavior with unit tests.
- Preserve half-open time ranges: adjacent appointments may touch but cannot overlap.
- Never replace database conflict protection with application-only checks.
- Validate all public input with Zod and keep the OpenAPI document synchronized with public behavior.
- Never commit credentials, production data, customer information, private keys, or real environment files.
- Keep changes focused; unrelated formatting or dependency updates should use separate pull requests.

## Pull requests

1. Branch from the current default branch.
2. Add or update tests before changing behavior.
3. Run `npm run check` and the PostgreSQL integration suite.
4. Update `CHANGELOG.md` for user-visible changes.
5. Update API, deployment, and security documentation when their contracts change.
6. Complete the pull request template and explain any migration or compatibility impact.

Maintainers may request smaller commits or a design issue before reviewing a large change. Approval does not guarantee immediate release.

## Contribution licensing

Unless you explicitly state otherwise, any contribution intentionally submitted for inclusion in this project is provided under the Apache License, Version 2.0, as described in section 5 of that license. You must have the right to submit the contribution and must preserve applicable third-party notices.
