# Verified connector release records

A `verified` designation is a version-specific PipSync maintainer review of this repository's published checklist. It is not an independent security audit, broker/provider certification, live-readiness decision, or performance claim.

## `reference.synthetic-json` — connector 1.0.0 / kit 1.0.0

| Field | Record |
| --- | --- |
| Governance level | `verified` |
| Owner | PipSync repository maintainers (`@pipsyncio`) |
| Reviewer | PipSync repository maintainers (`@pipsyncio`) |
| Review date | 2026-08-25 |
| Release ref | Immutable Git tag `v1.0.0`; publication must verify that it resolves to the commit containing this record |
| Supported input | Synthetic JSON object or JSON-object string documented in `README.md` |
| Runtime boundary | Deterministic normalization only; no network, credential, environment, persistence, broker, or order-execution integration |

### Reviewed invariants

- exact descriptor, result, error, envelope, nested source, and adapter-metadata property allowlists
- missing, invalid, and conflicting instrument/direction aliases fail closed
- calendar-aware RFC 3339 timestamps, including offset-normalized leap seconds
- semantic idempotency-key recomputation and cross-case collision checks
- input immutability and repeat determinism
- explicit fail-closed conversion to the separate `pipsync.signal.v1` interchange contract
- conservative token-based static source policy allowing only relative runtime imports and the named `node:crypto` `createHash` primitive; this gate is not a runtime sandbox
- zero runtime dependencies and synthetic-only fixtures

### Required release evidence

The immutable release ref must pass all of the following from a clean checkout:

```bash
npm ci
npm test
npm pack --dry-run
npm audit
```

CI exercises Node.js 20 and 22. The release artifact must be installed into an empty consumer project and import successfully before publication. If the tag does not contain this record or any listed check is skipped, the `verified` designation is not established for that artifact.

### Revocation

The designation must be downgraded or revoked if the connector gains an undeclared side effect, accepts conflicting required aliases, stops binding idempotency keys to semantic identity, permits unknown output properties, or no longer matches the recorded source policy. Revocation is recorded in this file and `CHANGELOG.md`.
