import assert from "node:assert/strict";
import test from "node:test";

import { PaperSink, SyntheticJsonConnector } from "../dist/index.js";

function fixtureEnvelope() {
  const result = new SyntheticJsonConnector().normalize(
    { messageId: "synthetic-message-001", instrument: "EURUSD", direction: "BUY" },
    { receivedAt: "2026-01-15T10:30:00Z" }
  );
  assert.equal(result.ok, true);
  return result.envelope;
}

test("PaperSink creates deterministic, visibly paper-only receipts", () => {
  const sink = new PaperSink();
  const result = sink.submit(fixtureEnvelope());

  assert.deepEqual(result, {
    ok: true,
    duplicate: false,
    receipt: {
      paperId: "PAPER-B22A6DD4345E4F667013",
      mode: "paper",
      status: "accepted",
      idempotencyKey: "sig_99b1ddf60a670892a47978008269c63371a2159efa4e4b367944bc924cc56011",
      connectorId: "reference.synthetic-json",
      sourceMessageId: "synthetic-message-001",
      instrument: "EURUSD",
      direction: "BUY",
      recordedAt: "2026-01-15T10:30:00Z"
    }
  });
  assert.equal(sink.receiptCount, 1);
  assert.equal(Object.isFrozen(result.receipt), true);
});

test("duplicate submissions return the immutable first receipt", () => {
  const sink = new PaperSink();
  const envelope = fixtureEnvelope();
  const first = sink.submit(envelope);
  const duplicate = sink.submit(envelope);

  assert.equal(first.ok, true);
  assert.equal(duplicate.ok, true);
  assert.equal(first.duplicate, false);
  assert.equal(duplicate.duplicate, true);
  assert.strictEqual(first.receipt, duplicate.receipt);
  assert.equal(sink.receiptCount, 1);
});

test("same-process concurrent submissions claim one paper receipt", async () => {
  const sink = new PaperSink();
  const envelope = fixtureEnvelope();
  const results = await Promise.all(
    Array.from({ length: 25 }, async () => sink.submit(envelope))
  );

  assert.equal(results.filter((result) => result.ok && !result.duplicate).length, 1);
  assert.equal(results.filter((result) => result.ok && result.duplicate).length, 24);
  assert.equal(new Set(results.map((result) => (result.ok ? result.receipt.paperId : "error"))).size, 1);
  assert.equal(sink.receiptCount, 1);
});

test("runtime-invalid JavaScript input is rejected fail-closed", () => {
  const sink = new PaperSink();
  const result = sink.submit({});

  assert.deepEqual(result, {
    ok: false,
    error: {
      code: "PAPER_ENVELOPE_REJECTED",
      validationCode: "SCHEMA_VERSION_INVALID",
      message: "PaperSink rejected an invalid signal envelope"
    }
  });
  assert.equal(sink.receiptCount, 0);
});

test("forged semantic idempotency keys are rejected", () => {
  const sink = new PaperSink();
  const envelope = fixtureEnvelope();
  const result = sink.submit({
    ...envelope,
    idempotencyKey: `sig_${"0".repeat(64)}`
  });

  assert.equal(result.ok, false);
  assert.equal(result.error.validationCode, "IDEMPOTENCY_KEY_MISMATCH");
  assert.equal(sink.receiptCount, 0);
});
