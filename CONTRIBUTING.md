# Contributing

Connector contributions must stay normalization-only, deterministic, and safe to test offline.

## Required workflow

1. Open a proposal for a new source format or public-contract change.
2. State the connector ID, owner, governance level, supported source versions, stable source identity, timestamp rules, and unsupported cases.
3. Add only synthetic positive and negative fixtures.
4. Add conformance and unit tests, including missing instrument, missing direction, conflicting canonical/alias fields, malformed timestamps, unknown output properties, semantic idempotency, duplicate delivery, and intentional repeat behavior.
5. Run `npm ci`, `npm test`, and `npm pack --dry-run`.
6. Describe compatibility, security, and idempotency impact in the pull request.

Never contribute credentials, customer data, account identifiers, private URLs, production logs, copied private prompts, or real signals. Connectors must not read environment variables, make network calls, persist data, place orders, or silently guess required fields.

Read [`GOVERNANCE.md`](GOVERNANCE.md) before assigning a governance label. Contributors may propose `experimental` or `community`; only PipSync maintainers designate an exact release as `verified`.
