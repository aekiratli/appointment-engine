# Security Policy

## Supported versions

Security fixes are provided for the latest minor release of the current major version.

| Version | Supported |
| --- | --- |
| 1.x | Yes |
| < 1.0 | No |

## Reporting a vulnerability

Do not open a public issue, discussion, or pull request for a suspected vulnerability.

Use the repository's **Security → Report a vulnerability** form to submit a private report. Include:

- affected version or commit;
- impacted endpoints and trust boundary;
- reproduction steps or a minimal proof of concept;
- expected impact;
- any known mitigations;
- whether customer or tenant data was accessed.

If private vulnerability reporting is not enabled, open a public issue containing only a request for a private security contact. Do not include vulnerability details in that issue.

Maintainers will acknowledge a complete report as soon as practical, validate its severity, coordinate a fix privately, and publish an advisory when users need to take action. Response times are targets, not a service-level agreement.

## Scope priorities

Reports are especially useful when they involve:

- tenant or location isolation bypass;
- JWT, membership, or role authorization bypass;
- RLS context escape;
- appointment conflict or idempotency bypass;
- management-token disclosure or prediction;
- SQL injection, unsafe migration behavior, or credential exposure;
- denial of service against public booking endpoints.

Reports that require publishing real personal data, attacking systems without permission, social engineering, or destructive load testing are not accepted.
