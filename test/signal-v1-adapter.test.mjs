import assert from "node:assert/strict";
import test from "node:test";

import {
  PIPSYNC_SIGNAL_V1_VERSION,
  SyntheticJsonConnector,
  toPipsyncSignalV1,
  validatePipsyncSignalV1
} from "../dist/index.js";

const context = { receivedAt: "2026-08-25T12:00:00Z" };

function normalized(input = {}) {
  const result = new SyntheticJsonConnector().normalize(
    {
      messageId: "adapter-fixture",
      instrument: "EURUSD",
      direction: "BUY",
      entryPrice: "1.0850",
      stopLoss: "1.0820",
      takeProfits: ["1.0900"],
      ...input
    },
    context
  );
  assert.equal(result.ok, true);
  return result.envelope;
}

test("adapter emits the exact standalone pipsync.signal.v1 contract", () => {
  const result = toPipsyncSignalV1(normalized(), {
    id: "123e4567-e89b-12d3-a456-426614174000",
    channelName: "Synthetic channel",
    providerName: "Synthetic provider",
    status: "normalized"
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.signal, {
    schemaVersion: PIPSYNC_SIGNAL_V1_VERSION,
    id: "123e4567-e89b-12d3-a456-426614174000",
    instrument: "EURUSD",
    direction: "BUY",
    entryPrice: "1.0850",
    stopLoss: "1.0820",
    takeProfits: ["1.0900"],
    channelName: "Synthetic channel",
    providerName: "Synthetic provider",
    status: "normalized",
    receivedAt: context.receivedAt
  });
  assert.equal("idempotencyKey" in result.signal, false);
  assert.equal("source" in result.signal, false);
  assert.equal("occurredAt" in result.signal, false);
  assert.equal(validatePipsyncSignalV1(result.signal).ok, true);
  assert.equal(Object.isFrozen(result.signal), true);
  assert.equal(Object.isFrozen(result.signal.takeProfits), true);
});

test("adapter fails closed when the interchange contract requires missing entryPrice", () => {
  const envelope = normalized({ entryPrice: null });
  const result = toPipsyncSignalV1(envelope, {
    id: "123e4567-e89b-12d3-a456-426614174000",
    channelName: "Synthetic channel"
  });
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "ENTRY_PRICE_REQUIRED");
});

test("adapter accepts the v1 validator's UUID URN form", () => {
  const id = "URN:UUID:123e4567-e89b-12d3-a456-426614174000";
  const result = toPipsyncSignalV1(normalized(), {
    id,
    channelName: "Synthetic channel"
  });
  assert.equal(result.ok, true);
  assert.equal(result.signal.id, id);
  assert.equal(validatePipsyncSignalV1(result.signal).ok, true);
});

test("adapter rejects unknown metadata and signal validator rejects unknown fields", () => {
  const metadataResult = toPipsyncSignalV1(normalized(), {
    id: "123e4567-e89b-12d3-a456-426614174000",
    channelName: "Synthetic channel",
    rawPayload: "synthetic-private-value"
  });
  assert.equal(metadataResult.ok, false);
  assert.equal(metadataResult.error.code, "METADATA_INVALID");

  const validation = validatePipsyncSignalV1({
    schemaVersion: PIPSYNC_SIGNAL_V1_VERSION,
    id: "123e4567-e89b-12d3-a456-426614174000",
    instrument: "EURUSD",
    direction: "BUY",
    entryPrice: "1.0850",
    takeProfits: [],
    channelName: "Synthetic channel",
    receivedAt: context.receivedAt,
    rawPayload: { authorization: "synthetic-bearer-value" }
  });
  assert.equal(validation.ok, false);
  assert.equal(validation.error.code, "SIGNAL_FIELD_UNEXPECTED");
});

test("signal validator enforces standalone schema limits", () => {
  const validation = validatePipsyncSignalV1({
    schemaVersion: PIPSYNC_SIGNAL_V1_VERSION,
    id: "123e4567-e89b-12d3-a456-426614174000",
    instrument: "EURUSD",
    direction: "BUY",
    entryPrice: "1.0850",
    takeProfits: ["1.0900", "1.0900"],
    channelName: "Synthetic channel",
    receivedAt: context.receivedAt
  });
  assert.equal(validation.ok, false);
  assert.equal(validation.error.code, "TAKE_PROFITS_INVALID");
});
