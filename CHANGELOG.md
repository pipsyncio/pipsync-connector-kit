# Changelog

All notable changes are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and releases follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Added a supported-integration handoff after local connector conformance.

## [1.0.0] - 2026-08-25

### Added

- Stable TypeScript/JavaScript `SignalConnector` and versioned `SignalEnvelope` contracts.
- Deterministic SHA-256 idempotency helper with durable-source-ID precedence.
- Fail-closed synthetic JSON reference connector.
- Exported connector conformance harness and governance levels.
- Same-process `PaperSink` with deterministic `PAPER-…` receipts and duplicate suppression.
- Credential-free tests, source policy checks, package verification, and GitHub Actions workflow.
- Exact envelope/result allowlists, semantic idempotency validation, and cross-case collision checks.
- Fail-closed alias-conflict and strict RFC 3339 calendar validation.
- Explicit one-way adapter to the standalone `pipsync.signal.v1` interchange schema.
- Version-specific verified connector release record.
- Getter/proxy-safe input and single-read context snapshots with a no-throw boundary.
- Static-policy regression gates for escaped ambient identifiers and dynamic
  constructor chains.
- Standalone-schema parity for unbounded RFC 3339 fractional seconds.
- Standalone-schema parity for UUID URNs and offset-normalized leap seconds.

[Unreleased]: https://github.com/pipsyncio/pipsync-connector-kit/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/pipsyncio/pipsync-connector-kit/releases/tag/v1.0.0
