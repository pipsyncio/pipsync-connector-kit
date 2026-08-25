import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { inspectSourcePolicy } from "./policy-rules.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sourceRoot = path.join(root, "src");

async function sourceFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...(await sourceFiles(target)));
    else if (entry.name.endsWith(".ts")) files.push(target);
  }
  return files;
}

for (const file of await sourceFiles(sourceRoot)) {
  const content = await readFile(file, "utf8");
  const violations = inspectSourcePolicy(content, path.relative(root, file));
  assert.deepEqual(
    violations,
    [],
    `${path.relative(root, file)} violates the normalization-only source policy:\n${violations
      .map((violation) => `${violation.line}:${violation.column} ${violation.message}`)
      .join("\n")}`
  );
}

const manifest = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
assert.deepEqual(manifest.dependencies ?? {}, {}, "runtime dependencies must remain empty");
assert.equal(manifest.sideEffects, false);
assert.equal(manifest.engines.node, ">=20");

console.log(
  "Policy check passed: runtime source uses only relative imports and createHash, avoids direct ambient I/O capabilities, and has zero runtime dependencies."
);
