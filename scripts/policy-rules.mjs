import { builtinModules } from "node:module";

const BUILTINS = new Set(
  builtinModules.flatMap((name) => [name, name.startsWith("node:") ? name.slice(5) : `node:${name}`])
);
const BANNED_IDENTIFIERS = new Set([
  "Bun",
  "Date",
  "Deno",
  "EventSource",
  "Function",
  "SharedWorker",
  "WebSocket",
  "Worker",
  "XMLHttpRequest",
  "createRequire",
  "crypto",
  "eval",
  "fetch",
  "global",
  "globalThis",
  "indexedDB",
  "localStorage",
  "navigator",
  "performance",
  "process",
  "require"
]);

function tokenize(source) {
  const tokens = [];
  let index = 0;
  let line = 1;
  let column = 1;

  const advance = () => {
    const character = source[index];
    index += 1;
    if (character === "\n") {
      line += 1;
      column = 1;
    } else {
      column += 1;
    }
    return character;
  };

  const unicodeIdentifierEscape = () => {
    const match = /^\\u(?:\{([0-9A-Fa-f]{1,6})\}|([0-9A-Fa-f]{4}))/u.exec(source.slice(index));
    if (match === null) return undefined;
    const codePoint = Number.parseInt(match[1] ?? match[2], 16);
    if (codePoint > 0x10ffff) return undefined;
    return { text: match[0], value: String.fromCodePoint(codePoint) };
  };

  while (index < source.length) {
    const character = source[index];
    if (/\s/u.test(character)) {
      advance();
      continue;
    }
    if (character === "/" && source[index + 1] === "/") {
      while (index < source.length && advance() !== "\n") {
        // Skip line comment.
      }
      continue;
    }
    if (character === "/" && source[index + 1] === "*") {
      advance();
      advance();
      while (index < source.length && !(source[index] === "*" && source[index + 1] === "/")) {
        advance();
      }
      if (index < source.length) {
        advance();
        advance();
      }
      continue;
    }

    const startLine = line;
    const startColumn = column;
    if (character === '"' || character === "'") {
      const quote = advance();
      let value = "";
      let escaped = false;
      while (index < source.length) {
        const current = advance();
        if (current === "\\") {
          escaped = true;
          if (index < source.length) advance();
          continue;
        }
        if (current === quote) break;
        value += current;
      }
      tokens.push({ type: "string", value, escaped, line: startLine, column: startColumn });
      continue;
    }

    const escapedStart = unicodeIdentifierEscape();
    if (/[A-Za-z_$]/u.test(character) || escapedStart !== undefined) {
      let value = "";
      let escaped = false;
      while (index < source.length) {
        if (/[A-Za-z0-9_$]/u.test(source[index])) {
          value += advance();
          continue;
        }
        const identifierEscape = unicodeIdentifierEscape();
        if (identifierEscape === undefined || !/[A-Za-z0-9_$]/u.test(identifierEscape.value)) {
          break;
        }
        escaped = true;
        value += identifierEscape.value;
        for (let offset = 0; offset < identifierEscape.text.length; offset += 1) advance();
      }
      tokens.push({ type: "identifier", value, escaped, line: startLine, column: startColumn });
      continue;
    }

    tokens.push({ type: "punctuator", value: advance(), escaped: false, line: startLine, column: startColumn });
  }
  return tokens;
}

function isRelativeModule(specifier) {
  return specifier.startsWith("./") || specifier.startsWith("../");
}

/**
 * Conservative static repository policy, not a runtime sandbox. Runtime source
 * may import only relative modules and the exact named `node:crypto`
 * `createHash` primitive. Dynamic loading and direct ambient I/O capabilities
 * are rejected token-wise, including computed `process["env"]` access.
 */
export function inspectSourcePolicy(source, fileName = "source.ts") {
  const tokens = tokenize(source);
  const violations = [];
  const report = (token, message) =>
    violations.push({ fileName, line: token.line, column: token.column, message });

  const inspectModule = (token, specifier, declarationStart, declarationEnd) => {
    if (token.escaped) {
      report(token, "Escaped module specifiers are forbidden");
      return;
    }
    if (isRelativeModule(specifier)) return;
    if (specifier === "node:crypto") {
      const declaration = tokens.slice(declarationStart, declarationEnd + 1).map((item) => item.value);
      const exactNamedImport = declaration.join(" ") === "import { createHash } from node:crypto";
      if (!exactNamedImport) {
        report(token, "node:crypto imports are limited to the createHash named import");
      }
      return;
    }
    if (BUILTINS.has(specifier)) {
      report(token, `Node.js built-in module ${JSON.stringify(specifier)} is forbidden in runtime source`);
    } else {
      report(token, `External runtime module ${JSON.stringify(specifier)} is forbidden`);
    }
  };

  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token.type === "identifier" && token.escaped) {
      report(token, "Escaped identifiers are forbidden in runtime source");
    }
    if (token.type === "identifier" && BANNED_IDENTIFIERS.has(token.value)) {
      report(token, `Ambient runtime capability ${JSON.stringify(token.value)} is forbidden`);
    }
    if (
      (token.type === "identifier" &&
        token.value === "constructor" &&
        tokens[index - 1]?.value === ".") ||
      (token.type === "string" &&
        token.value === "constructor" &&
        tokens[index - 1]?.value === "[" &&
        tokens[index + 1]?.value === "]")
    ) {
      report(token, "Dynamic constructor property access is forbidden in runtime source");
    }

    if (token.type !== "identifier" || (token.value !== "import" && token.value !== "export")) {
      continue;
    }
    const next = tokens[index + 1];
    if (token.value === "import" && next?.value === "(") {
      report(token, "Dynamic import() is forbidden in runtime source");
      continue;
    }
    if (token.value === "import" && next?.value === ".") {
      report(token, "import.meta access is forbidden in runtime source");
      continue;
    }

    if (token.value === "import" && next?.type === "string") {
      inspectModule(next, next.value, index, index + 1);
      continue;
    }

    let cursor = index + 1;
    while (cursor < tokens.length && tokens[cursor].value !== ";") {
      if (tokens[cursor].type === "identifier" && ["import", "export"].includes(tokens[cursor].value)) {
        break;
      }
      if (tokens[cursor].value === "from" && tokens[cursor + 1]?.type === "string") {
        inspectModule(tokens[cursor + 1], tokens[cursor + 1].value, index, cursor + 1);
        break;
      }
      cursor += 1;
    }
  }
  return violations;
}
