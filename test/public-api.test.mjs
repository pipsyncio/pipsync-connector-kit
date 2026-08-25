import assert from "node:assert/strict";
import test from "node:test";

import * as kit from "../dist/index.js";

test("compiled JavaScript exposes the documented runtime surface", () => {
  assert.deepEqual(Object.keys(kit).sort(), [
    "ConnectorConformanceError",
    "PIPSYNC_SIGNAL_V1_VERSION",
    "PaperSink",
    "SIGNAL_ENVELOPE_VERSION",
    "SYNTHETIC_JSON_CONNECTOR",
    "SyntheticJsonConnector",
    "assertConnectorConformance",
    "createSignalIdempotencyKey",
    "runConnectorConformance",
    "toPipsyncSignalV1",
    "validatePipsyncSignalV1",
    "validateSignalEnvelope"
  ]);
});
