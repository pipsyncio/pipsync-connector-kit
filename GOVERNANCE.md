# Connector governance

Governance labels describe ownership and review state for one connector version. They are not inherited forever, and they do not claim sender authenticity, service availability, trading performance, broker approval, or live-order safety.

## Levels

### `experimental`

- suitable for prototypes and early feedback
- may change without a compatibility window before 1.0
- must not be enabled by default in a host application
- must use synthetic fixtures and remain normalization-only
- may not display a PipSync verification badge

New connector proposals begin here.

### `community`

- has a named public maintainer and support location
- declares its supported source payload versions
- passes the current conformance harness with positive and negative fixtures
- documents identity, timestamp, alias, and failure behavior
- has no network, credential, persistence, or execution behavior inside `normalize`
- follows Semantic Versioning and publishes security-reporting instructions

Community status is self-managed and is not a PipSync endorsement.

### `verified`

Only PipSync maintainers may designate this level. The designation is version-specific and requires all community criteria plus:

- maintainer review of source, dependency lock, provenance, and release artifact
- an explicit fail-closed test matrix for required fields and ambiguity
- deterministic idempotency tests using authenticated durable source IDs where available
- no secret reads, hidden network calls, broker calls, or implicit live side effects
- documented ownership and a review date in the release record
- a clean release validation run from a reproducible checkout

The included `reference.synthetic-json` connector is verified only as the first-party, network-free reference implementation shipped in this repository. Its version-specific owner, reviewer, review date, scope, and evidence are recorded in [`VERIFIED_RELEASES.md`](VERIFIED_RELEASES.md). Its label does not extend to copied or modified connectors.

## Promotion process

1. Open a proposal describing the source format, source identity, normalization rules, timestamps, unsupported cases, and maintainer.
2. Add synthetic valid and invalid fixtures. Never contribute real customer payloads.
3. Run `assertConnectorConformance` and the repository release checks.
4. Request the next governance level in the pull request.
5. Record the approved level, connector version, owner, reviewer, review date, immutable release ref, scope, and evidence in [`VERIFIED_RELEASES.md`](VERIFIED_RELEASES.md).

Passing automated tests is necessary but not sufficient for `verified` status.

## Revocation and downgrade

Maintainers may downgrade or revoke a designation when ownership lapses, a vulnerability is unresolved, the upstream source changes incompatibly, deterministic identity is no longer reliable, or a connector gains an undeclared side effect. A downgrade must be recorded in the changelog. Hosts should pin connector versions and must not treat a label fetched from a mutable branch as authorization.

## Compatibility

The kit follows Semantic Versioning. Changes to `SignalConnector`, `SignalEnvelope`, normalization error codes, idempotency semantics, governance values, conformance-case shapes, or `PaperSink` receipts are public-contract changes.

- optional backward-compatible additions: minor release
- fixes preserving accepted behavior: patch release
- removed/renamed fields, new required fields, narrowed values, or changed identity rules: major release

Connector packages version independently from this kit and must state the supported kit major.

## Naming and claims

- Connector IDs use lowercase dot-separated or hyphen-separated segments and are globally scoped by publisher.
- Do not use `verified` in a package name or README unless the exact release was designated by PipSync maintainers.
- Do not use PipSync or provider trademarks in a way that implies ownership or endorsement.
- Do not claim live execution, guaranteed compatibility, guaranteed fills, safety, profitability, or broker/provider certification from conformance results.
