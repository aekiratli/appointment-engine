# Open-Source Release Checklist

## Repository boundary

- [ ] Publish the contents of `appointment-engine/` as the new repository root.
- [ ] Do not publish its current parent repository or inherit the parent Git history.
- [ ] Initialize a fresh Git repository after copying only this directory.
- [ ] Confirm `git rev-parse --show-toplevel` points to the standalone engine directory.

The parent workspace contains unrelated credentials and signing/provisioning material. A `.gitignore` entry does not remove secrets that already exist in Git history.

## Secrets and data

- [ ] Run `npm run repository:check` and `npm run brandcheck`.
- [ ] Inspect `git status --ignored` before the first commit.
- [ ] Scan the full new history with GitHub secret scanning or an equivalent tool.
- [ ] Confirm no `.env`, private key, certificate, provisioning profile, database dump, log, backup, or customer export is tracked.
- [ ] Confirm `.env.example` contains only inert examples.

## Legal and project metadata

- [ ] Confirm Apache-2.0 is the intended license with the actual copyright owner.
- [ ] Replace the generic contributor attribution in `NOTICE` if a person or legal entity should hold the initial copyright notice.
- [ ] Review third-party notices before distributing bundled binaries or assets.
- [ ] Set the repository description, topics, homepage, and default branch.

## GitHub settings

- [ ] Enable private vulnerability reporting and Dependabot security updates.
- [ ] Enable secret scanning and push protection when available.
- [ ] Require the CI checks on protected branches.
- [ ] Require pull-request review and prevent force-pushes to the default branch.
- [ ] Enable Discussions if community support will use it.
- [ ] Assign at least two trusted security/maintenance contacts when possible.

## Release readiness

- [ ] Run `npm ci && npm run check` from a clean clone.
- [ ] Run PostgreSQL migrations and integration tests on a disposable database.
- [ ] Verify `/api/openapi.json`, liveness, and readiness endpoints.
- [ ] Create the initial release from a signed or verified tag.
