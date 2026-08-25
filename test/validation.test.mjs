import assert from "node:assert/strict";
import test from "node:test";

import { SyntheticJsonConnector, validateSignalEnvelope } from "../dist/index.js";

function envelope() {
  const result = new SyntheticJsonConnector().normalize(
    { messageId: "validation-fixture", instrument: "EURUSD", direction: "BUY" },
    { receivedAt: "2026-08-25T12:00:00Z" }
  );
  assert.equal(result.ok, true);
  return result.envelope;
}

test("envelope validator rejects top-level raw payloads and unknown fields", () => {
  const validation = validateSignalEnvelope({
    ...envelope(),
    rawPayload: { authorization: "synthetic-bearer-value" }
  });
  assert.equal(validation.ok, false);
  assert.equal(validation.error.code, "ENVELOPE_FIELD_UNEXPECTED");
});

test("envelope validator rejects unknown nested source fields", () => {
  const fixture = envelope();
  const validation = validateSignalEnvelope({
    ...fixture,
    source: { ...fixture.source, rawPayload: "synthetic-private-value" }
  });
  assert.equal(validation.ok, false);
  assert.equal(validation.error.code, "SOURCE_FIELD_UNEXPECTED");
});

test("envelope validator rejects non-JSON array properties", () => {
  const fixture = envelope();
  const takeProfits = [];
  takeProfits.rawPayload = "synthetic-private-value";
  const validation = validateSignalEnvelope({ ...fixture, takeProfits });
  assert.equal(validation.ok, false);
  assert.equal(validation.error.code, "TAKE_PROFITS_INVALID");
});

test("envelope validator binds idempotencyKey to semantic identity", () => {
  const validation = validateSignalEnvelope({
    ...envelope(),
    idempotencyKey: `sig_${"0".repeat(64)}`
  });
  assert.equal(validation.ok, false);
  assert.equal(validation.error.code, "IDEMPOTENCY_KEY_MISMATCH");
});
