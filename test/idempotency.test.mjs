import assert from "node:assert/strict";
import test from "node:test";

import { createSignalIdempotencyKey } from "../dist/index.js";

const base = {
  connectorId: "community.synthetic",
  instrument: "EURUSD",
  direction: "BUY",
  occurredAt: "2026-01-15T10:30:00Z",
  takeProfits: []
};

test("durable source message ID is connector-scoped and content-independent", () => {
  const first = createSignalIdempotencyKey({ ...base, messageId: "message-1" });
  const redelivery = createSignalIdempotencyKey({
    ...base,
    messageId: "message-1",
    instrument: "GBPUSD",
    direction: "SELL"
  });
  const otherConnector = createSignalIdempotencyKey({
    ...base,
    connectorId: "community.other",
    messageId: "message-1"
  });

  assert.equal(first, redelivery);
  assert.notEqual(first, otherConnector);
  assert.match(first, /^sig_[a-f0-9]{64}$/);
});

test("content fallback is deterministic and occurrence-specific", () => {
  const first = createSignalIdempotencyKey(base);
  const repeat = createSignalIdempotencyKey({ ...base, takeProfits: [] });
  const later = createSignalIdempotencyKey({ ...base, occurredAt: "2026-01-15T10:31:00Z" });

  assert.equal(first, repeat);
  assert.notEqual(first, later);
});

test("invalid identity scope fails closed", () => {
  assert.throws(
    () => createSignalIdempotencyKey({ ...base, connectorId: "Invalid Connector" }),
    /connectorId is invalid/
  );
  assert.throws(
    () => createSignalIdempotencyKey({ ...base, messageId: "   " }),
    /messageId must be a non-empty string/
  );
});
