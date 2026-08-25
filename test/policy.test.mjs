import assert from "node:assert/strict";
import test from "node:test";

import { inspectSourcePolicy } from "../scripts/policy-rules.mjs";

test("policy accepts relative modules and the exact deterministic hashing import", () => {
  assert.deepEqual(
    inspectSourcePolicy(
      'import { createHash } from "node:crypto";\nimport { value } from "./local.js";\nexport { value };'
    ),
    []
  );
});

test("policy rejects common network, persistence, process, and dynamic-load bypasses", async (t) => {
  const cases = [
    'import https from "https";',
    'import { readFile } from "node:fs/promises";',
    'import { lookup } from "node:dns";',
    'const secret = process["env"].API_KEY;',
    'globalThis.fetch("https://example.invalid");',
    'await import("node:https");',
    'require("node:fs");',
    'import { randomBytes } from "node:crypto";',
    'const now = Date.now();',
    'crypto.getRandomValues(new Uint8Array(8));',
    'localStorage.setItem("key", "value");'
    ,String.raw`const secret = proc\u0065ss.env.API_KEY;`
    ,'const secret = ({}).constructor.constructor("return process.env.API_KEY")();'
    ,'const secret = ({})["constructor"]["constructor"]("return process.env.API_KEY")();'
  ];
  for (const source of cases) {
    await t.test(source, () => {
      assert.ok(inspectSourcePolicy(source).length > 0);
    });
  }
});
