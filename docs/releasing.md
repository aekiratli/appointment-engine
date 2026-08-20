# Release Process

1. Confirm the default branch is green and PostgreSQL integration tests pass.
2. Review dependency and security alerts.
3. Update `CHANGELOG.md`, package version, and any compatibility documentation.
4. Run `npm ci && npm run check` from a clean checkout.
5. Apply migrations to a disposable database and run the integration suite.
6. Build and smoke-test the standalone server and health endpoints.
7. Tag the exact reviewed commit using Semantic Versioning, for example `v1.1.0`.
8. Publish GitHub release notes from the changelog.
9. Deploy migrations before application instances.
10. Monitor errors, latency, conflicts, and database health during rollout.

Breaking public API, schema, authentication, tenant-isolation, or scheduling-semantic changes require a major version unless a documented migration preserves compatibility.
