import { createHash } from "node:crypto";

import type { JsonValue, SignalDirection } from "./types.js";

const CONNECTOR_ID = /^[a-z0-9]+(?:[.-][a-z0-9]+)*$/u;

export interface SignalIdentity {
  readonly connectorId: string;
  readonly messageId?: string;
  readonly instrument: string;
  readonly direction: SignalDirection;
  readonly occurredAt: string;
  readonly entryPrice?: string;
  readonly stopLoss?: string;
  readonly takeProfits: readonly string[];
}

function canonicalJson(value: JsonValue): string {
  if (value === null || typeof value === "boolean" || typeof value === "string") {
    return JSON.stringify(value);
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError("Canonical JSON numbers must be finite");
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  }

  const record = value as { readonly [key: string]: JsonValue };
  return `{${Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key] as JsonValue)}`)
    .join(",")}}`;
}

function digest(value: JsonValue): string {
  return createHash("sha256").update(canonicalJson(value), "utf8").digest("hex");
}

/**
 * Build a deterministic, connector-scoped identity. A durable source message
 * ID takes precedence over mutable signal content. Without one, normalized
 * content plus occurrence time forms an exact-occurrence fallback.
 */
export function createSignalIdempotencyKey(identity: SignalIdentity): `sig_${string}` {
  if (!CONNECTOR_ID.test(identity.connectorId)) throw new TypeError("connectorId is invalid");
  const messageId = identity.messageId?.trim();
  if (identity.messageId !== undefined && messageId === "") {
    throw new TypeError("messageId must be a non-empty string when provided");
  }

  const scopedIdentity: JsonValue = messageId
    ? {
        connectorId: identity.connectorId,
        messageId
      }
    : {
        connectorId: identity.connectorId,
        direction: identity.direction,
        entryPrice: identity.entryPrice ?? null,
        instrument: identity.instrument,
        occurredAt: identity.occurredAt,
        stopLoss: identity.stopLoss ?? null,
        takeProfits: [...identity.takeProfits]
      };

  return `sig_${digest(scopedIdentity)}`;
}

export function createPaperId(idempotencyKey: string): `PAPER-${string}` {
  const value = createHash("sha256").update(idempotencyKey, "utf8").digest("hex");
  return `PAPER-${value.slice(0, 20).toUpperCase()}`;
}
