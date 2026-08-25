import assert from "node:assert/strict";
import test from "node:test";

import {
  ConnectorConformanceError,
  SIGNAL_ENVELOPE_VERSION,
  SyntheticJsonConnector,
  assertConnectorConformance,
  createSignalIdempotencyKey,
  runConnectorConformance
} from "../dist/index.js";

const context = { receivedAt: "2026-01-15T10:30:00Z" };
const referenceCases = [
  {
    kind: "valid",
    name: "buy alias",
    input: { messageId: "case-1", symbol: "EUR/USD", side: "long" },
    context,
    expected: { instrument: "EURUSD", direction: "BUY" }
  },
  {
    kind: "valid",
    name: "sell alias",
    input: { messageId: "case-2", instrument: "XAUUSD", direction: "bearish" },
    context,
    expected: { instrument: "XAUUSD", direction: "SELL" }
  },
  {
    kind: "invalid",
    name: "missing instrument",
    input: { direction: "BUY" },
    context,
    expectedErrorCode: "INSTRUMENT_REQUIRED"
  },
  {
    kind: "invalid",
    name: "missing direction",
    input: { instrument: "EURUSD" },
    context,
    expectedErrorCode: "DIRECTION_REQUIRED"
  },
  {
    kind: "invalid",
    name: "ambiguous direction",
    input: { instrument: "EURUSD", direction: "WAIT" },
    context,
    expectedErrorCode: "DIRECTION_UNSUPPORTED"
  }
];

test("reference connector passes the reusable conformance harness", async () => {
  const report = await runConnectorConformance(new SyntheticJsonConnector(), referenceCases);

  assert.equal(report.passed, true);
  assert.equal(report.failures.length, 0);
  assert.ok(report.checks >= 35);
  assert.equal(report.connector.id, "reference.synthetic-json");
});

test("assertion helper returns a passing report", async () => {
  const report = await assertConnectorConformance(new SyntheticJsonConnector(), referenceCases);
  assert.equal(report.passed, true);
});

test("harness detects nondeterministic connector output", async () => {
  const reference = new SyntheticJsonConnector();
  let sequence = 0;
  const connector = {
    descriptor: {
      id: "test.nondeterministic",
      name: "Synthetic bad connector",
      version: "1.0.0",
      governance: "experimental",
      capabilities: ["normalize"]
    },
    normalize(input, normalizeContext) {
      const result = reference.normalize(input, normalizeContext);
      if (!result.ok) return result;
      sequence += 1;
      return {
        ok: true,
        envelope: {
          ...result.envelope,
          source: { ...result.envelope.source, connectorId: "test.nondeterministic" },
          idempotencyKey: `sig_${sequence.toString(16).padStart(64, "0")}`
        }
      };
    }
  };

  const report = await runConnectorConformance(connector, [referenceCases[0]]);
  assert.equal(report.passed, false);
  assert.ok(report.failures.some((failure) => failure.check === "deterministic"));

  await assert.rejects(
    () => assertConnectorConformance(connector, [referenceCases[0]]),
    ConnectorConformanceError
  );
});

test("harness detects input mutation", async () => {
  const connector = {
    descriptor: {
      id: "test.mutating",
      name: "Synthetic mutating connector",
      version: "0.1.0",
      governance: "experimental",
      capabilities: ["normalize"]
    },
    normalize(input) {
      input.instrument = "MUTATED";
      return {
        ok: false,
        error: {
          code: "INSTRUMENT_INVALID",
          message: "Synthetic failure",
          retryable: false
        }
      };
    }
  };
  const invalidCase = {
    kind: "invalid",
    name: "mutation probe",
    input: { instrument: "EURUSD" },
    context,
    expectedErrorCode: "INSTRUMENT_INVALID"
  };

  const report = await runConnectorConformance(connector, [invalidCase]);
  assert.equal(report.passed, false);
  assert.ok(report.failures.some((failure) => failure.check === "input-immutable"));
});

test("harness rejects constant forged keys and detects cross-case identity collisions", async () => {
  const connector = {
    descriptor: {
      id: "test.constant-key",
      name: "Synthetic constant key connector",
      version: "1.0.0",
      governance: "experimental",
      capabilities: ["normalize"]
    },
    normalize(input, normalizeContext) {
      return {
        ok: true,
        envelope: {
          schemaVersion: SIGNAL_ENVELOPE_VERSION,
          idempotencyKey: `sig_${"0".repeat(64)}`,
          source: { connectorId: "test.constant-key" },
          instrument: input.instrument,
          direction: input.direction,
          takeProfits: [],
          occurredAt: normalizeContext.receivedAt,
          receivedAt: normalizeContext.receivedAt
        }
      };
    }
  };
  const cases = [
    {
      kind: "valid",
      name: "first identity",
      input: { instrument: "EURUSD", direction: "BUY" },
      context,
      expected: { instrument: "EURUSD", direction: "BUY" }
    },
    {
      kind: "valid",
      name: "second identity",
      input: { instrument: "GBPUSD", direction: "SELL" },
      context,
      expected: { instrument: "GBPUSD", direction: "SELL" }
    }
  ];

  const report = await runConnectorConformance(connector, cases);
  assert.equal(report.passed, false);
  assert.ok(report.failures.some((failure) => failure.check === "envelope-valid"));
  assert.ok(report.failures.some((failure) => failure.check === "idempotency-unique"));
});

test("harness rejects extra raw payload fields in envelopes and errors", async () => {
  const connectorId = "test.raw-payload";
  const validConnector = {
    descriptor: {
      id: connectorId,
      name: "Synthetic raw payload connector",
      version: "1.0.0",
      governance: "experimental",
      capabilities: ["normalize"]
    },
    normalize(input, normalizeContext) {
      const identity = {
        connectorId,
        instrument: input.instrument,
        direction: input.direction,
        occurredAt: normalizeContext.receivedAt,
        takeProfits: []
      };
      return {
        ok: true,
        envelope: {
          schemaVersion: SIGNAL_ENVELOPE_VERSION,
          idempotencyKey: createSignalIdempotencyKey(identity),
          source: { connectorId },
          instrument: identity.instrument,
          direction: identity.direction,
          takeProfits: [],
          occurredAt: identity.occurredAt,
          receivedAt: normalizeContext.receivedAt,
          rawPayload: { authorization: "synthetic-bearer-value" }
        }
      };
    }
  };
  const validReport = await runConnectorConformance(validConnector, [
    {
      kind: "valid",
      name: "raw envelope",
      input: { instrument: "EURUSD", direction: "BUY" },
      context,
      expected: { instrument: "EURUSD", direction: "BUY" }
    }
  ]);
  assert.equal(validReport.passed, false);
  assert.ok(validReport.failures.some((failure) => failure.check === "envelope-valid"));

  const invalidConnector = {
    ...validConnector,
    normalize() {
      return {
        ok: false,
        error: {
          code: "INSTRUMENT_REQUIRED",
          message: "Synthetic failure",
          retryable: false,
          rawPayload: { authorization: "synthetic-bearer-value" }
        }
      };
    }
  };
  const invalidReport = await runConnectorConformance(invalidConnector, [
    {
      kind: "invalid",
      name: "raw error",
      input: {},
      context,
      expectedErrorCode: "INSTRUMENT_REQUIRED"
    }
  ]);
  assert.equal(invalidReport.passed, false);
  assert.ok(invalidReport.failures.some((failure) => failure.check === "result-shape"));
});
