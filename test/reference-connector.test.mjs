import assert from "node:assert/strict";
import test from "node:test";

import {
  SYNTHETIC_JSON_CONNECTOR,
  SyntheticJsonConnector,
  validateSignalEnvelope
} from "../dist/index.js";

const context = Object.freeze({ receivedAt: "2026-01-15T10:30:00Z" });

function expectEnvelope(result) {
  assert.equal(result.ok, true, result.ok ? undefined : result.error.code);
  return result.envelope;
}

test("reference descriptor is explicit and normalization-only", () => {
  assert.deepEqual(SYNTHETIC_JSON_CONNECTOR, {
    id: "reference.synthetic-json",
    name: "Synthetic JSON reference connector",
    version: "1.0.0",
    governance: "verified",
    capabilities: ["normalize"]
  });
  assert.equal(Object.isFrozen(SYNTHETIC_JSON_CONNECTOR), true);
  assert.equal(Object.isFrozen(SYNTHETIC_JSON_CONNECTOR.capabilities), true);
});

test("normalizes aliases into a frozen, valid envelope with a stable vector", () => {
  const connector = new SyntheticJsonConnector();
  const result = connector.normalize(
    {
      messageId: "synthetic-message-001",
      symbol: "EUR/USD",
      side: "long",
      entryPrice: "1.0850",
      stopLoss: "1.0820",
      takeProfits: ["1.0900"]
    },
    context
  );
  const envelope = expectEnvelope(result);

  assert.deepEqual(envelope, {
    schemaVersion: "pipsync.signal-envelope.v1",
    idempotencyKey: "sig_99b1ddf60a670892a47978008269c63371a2159efa4e4b367944bc924cc56011",
    source: {
      connectorId: "reference.synthetic-json",
      messageId: "synthetic-message-001"
    },
    instrument: "EURUSD",
    direction: "BUY",
    entryPrice: "1.0850",
    stopLoss: "1.0820",
    takeProfits: ["1.0900"],
    occurredAt: "2026-01-15T10:30:00Z",
    receivedAt: "2026-01-15T10:30:00Z"
  });
  assert.equal(validateSignalEnvelope(envelope).ok, true);
  assert.equal(Object.isFrozen(envelope), true);
  assert.equal(Object.isFrozen(envelope.source), true);
  assert.equal(Object.isFrozen(envelope.takeProfits), true);
});

test("JSON formatting and object key order do not affect durable-message identity", () => {
  const connector = new SyntheticJsonConnector();
  const objectResult = connector.normalize(
    { messageId: "fixture-002", instrument: "XAU-USD", direction: "SELL" },
    context
  );
  const stringResult = connector.normalize(
    '{\n  "direction": "SELL", "instrument": "XAU-USD", "messageId": "fixture-002"\n}',
    context
  );

  assert.equal(expectEnvelope(objectResult).idempotencyKey, expectEnvelope(stringResult).idempotencyKey);
});

test("authenticated source message identity takes precedence over mutable content", () => {
  const connector = new SyntheticJsonConnector();
  const first = expectEnvelope(
    connector.normalize(
      { messageId: "fixture-003", instrument: "EURUSD", direction: "BUY" },
      context
    )
  );
  const redelivery = expectEnvelope(
    connector.normalize(
      { messageId: "fixture-003", instrument: "GBPUSD", direction: "SELL" },
      context
    )
  );

  assert.equal(first.idempotencyKey, redelivery.idempotencyKey);
});

test("fallback identity uses normalized content and occurrence time", () => {
  const connector = new SyntheticJsonConnector();
  const first = expectEnvelope(
    connector.normalize(
      { instrument: "EUR/USD", direction: "buy", occurredAt: "2026-01-15T10:00:00Z" },
      context
    )
  );
  const equivalent = expectEnvelope(
    connector.normalize(
      { instrument: "EURUSD", direction: "LONG", occurredAt: "2026-01-15T10:00:00Z" },
      { receivedAt: "2026-01-15T10:31:00Z" }
    )
  );
  const laterOccurrence = expectEnvelope(
    connector.normalize(
      { instrument: "EURUSD", direction: "BUY", occurredAt: "2026-01-15T10:01:00Z" },
      context
    )
  );

  assert.equal(first.idempotencyKey, equivalent.idempotencyKey);
  assert.notEqual(first.idempotencyKey, laterOccurrence.idempotencyKey);
});

test("unknown fields are neither propagated nor able to mutate the input", () => {
  const connector = new SyntheticJsonConnector();
  const input = {
    messageId: "fixture-004",
    instrument: "EURUSD",
    direction: "BUY",
    ignoredField: "synthetic-private-value"
  };
  const before = structuredClone(input);
  const envelope = expectEnvelope(connector.normalize(input, context));

  assert.deepEqual(input, before);
  assert.equal("ignoredField" in envelope, false);
});

test("numeric decimal values normalize to strings without losing explicit zero", () => {
  const connector = new SyntheticJsonConnector();
  const envelope = expectEnvelope(
    connector.normalize(
      {
        messageId: "fixture-005",
        instrument: "EURUSD",
        direction: "bullish",
        entryPrice: 0,
        stopLoss: 1.08,
        takeProfits: [1.09, "1.1000"]
      },
      context
    )
  );

  assert.equal(envelope.entryPrice, "0");
  assert.equal(envelope.stopLoss, "1.08");
  assert.deepEqual(envelope.takeProfits, ["1.09", "1.1000"]);
});

test("required and ambiguous fields fail closed with stable codes", async (t) => {
  const connector = new SyntheticJsonConnector();
  const cases = [
    [{ direction: "BUY" }, "INSTRUMENT_REQUIRED"],
    [{ instrument: "EURUSD" }, "DIRECTION_REQUIRED"],
    [{ instrument: "EURUSD", direction: "hold" }, "DIRECTION_UNSUPPORTED"],
    [{ instrument: 42, direction: "BUY" }, "INSTRUMENT_INVALID"],
    [{ instrument: "EURUSD", direction: "BUY", messageId: 42 }, "MESSAGE_ID_INVALID"],
    [{ instrument: "EURUSD", direction: "BUY", entryPrice: -1 }, "ENTRY_PRICE_INVALID"],
    [{ instrument: "EURUSD", direction: "BUY", takeProfits: "1.09" }, "TAKE_PROFITS_INVALID"],
    [
      { instrument: "EURUSD", symbol: "GBPUSD", direction: "BUY" },
      "INSTRUMENT_CONFLICT"
    ],
    [
      { instrument: "EURUSD", direction: "BUY", side: "SELL" },
      "DIRECTION_CONFLICT"
    ],
    [
      { instrument: null, symbol: "EURUSD", direction: "BUY" },
      "INSTRUMENT_INVALID"
    ],
    [
      { instrument: "EURUSD", direction: null, side: "BUY" },
      "DIRECTION_UNSUPPORTED"
    ],
    ["not-json", "INVALID_JSON"],
    [[], "INPUT_NOT_OBJECT"]
  ];

  for (const [input, code] of cases) {
    await t.test(code, () => {
      const result = connector.normalize(input, context);
      assert.equal(result.ok, false);
      assert.equal(result.error.code, code);
      assert.equal(result.error.retryable, false);
      assert.equal(JSON.stringify(result).includes(JSON.stringify(input)), false);
    });
  }
});

test("exotic objects and property traps return a fail-closed result without throwing", () => {
  const connector = new SyntheticJsonConnector();
  const getterInput = Object.defineProperty(
    { direction: "BUY" },
    "instrument",
    {
      enumerable: true,
      get() {
        throw new Error("must not execute");
      }
    }
  );
  const proxyInput = new Proxy(
    {},
    {
      getOwnPropertyDescriptor() {
        throw new Error("proxy trap");
      }
    }
  );
  const trappedContext = Object.defineProperty({}, "receivedAt", {
    enumerable: true,
    get() {
      throw new Error("context getter");
    }
  });
  let getterReads = 0;
  const changingContext = Object.defineProperty({}, "receivedAt", {
    enumerable: true,
    get() {
      getterReads += 1;
      return getterReads === 1 ? "2026-01-15T10:30:00Z" : "2026-01-15T10:31:00Z";
    }
  });

  for (const [input, normalizeContext] of [
    [getterInput, context],
    [proxyInput, context],
    [{ instrument: "EURUSD", direction: "BUY" }, trappedContext],
    [{ instrument: "EURUSD", direction: "BUY" }, changingContext]
  ]) {
    let result;
    assert.doesNotThrow(() => {
      result = connector.normalize(input, normalizeContext);
    });
    assert.equal(result.ok, false);
    assert.equal(result.error.retryable, false);
    assert.equal(JSON.stringify(result).includes("proxy trap"), false);
  }
  assert.equal(getterReads, 0, "receivedAt getters must never be invoked");
});

test("equivalent canonical fields and aliases are accepted", () => {
  const result = new SyntheticJsonConnector().normalize(
    { instrument: "EUR/USD", symbol: "EURUSD", direction: "long", side: "BUY" },
    context
  );
  assert.equal(result.ok, true);
  assert.equal(result.envelope.instrument, "EURUSD");
  assert.equal(result.envelope.direction, "BUY");
});

test("invalid host and source timestamps fail before an envelope is created", () => {
  const connector = new SyntheticJsonConnector();
  const badHost = connector.normalize(
    { instrument: "EURUSD", direction: "BUY" },
    { receivedAt: "not-a-time" }
  );
  const badSource = connector.normalize(
    { instrument: "EURUSD", direction: "BUY", occurredAt: "not-a-time" },
    context
  );

  assert.equal(badHost.ok, false);
  assert.equal(badHost.error.code, "RECEIVED_AT_INVALID");
  assert.equal(badSource.ok, false);
  assert.equal(badSource.error.code, "OCCURRED_AT_INVALID");
});

test("calendar-invalid RFC 3339 lookalikes fail closed", () => {
  const connector = new SyntheticJsonConnector();
  for (const occurredAt of [
    "2026-02-29T10:30:00Z",
    "2026-02-31T10:30:00Z",
    "2026-01-15T24:00:00Z",
    "2026-01-15T10:60:00Z",
    "2026-01-15T10:30:60Z",
    "2026-12-31T23:59:60+23:59",
    "2026-01-15T10:30:00+24:00"
  ]) {
    const result = connector.normalize({ instrument: "EURUSD", direction: "BUY", occurredAt }, context);
    assert.equal(result.ok, false, occurredAt);
    assert.equal(result.error.code, "OCCURRED_AT_INVALID", occurredAt);
  }

  const leapDay = connector.normalize(
    { instrument: "EURUSD", direction: "BUY", occurredAt: "2024-02-29T10:30:00Z" },
    context
  );
  assert.equal(leapDay.ok, true);

  const longFraction = connector.normalize(
    {
      instrument: "EURUSD",
      direction: "BUY",
      occurredAt: "2026-08-25T12:00:00.1234567890Z"
    },
    context
  );
  assert.equal(longFraction.ok, true);

  for (const occurredAt of [
    "2016-12-31T23:59:60Z",
    "1990-12-31T15:59:60-08:00"
  ]) {
    const result = connector.normalize({ instrument: "EURUSD", direction: "BUY", occurredAt }, context);
    assert.equal(result.ok, true, occurredAt);
  }
});
