import { createSignalIdempotencyKey } from "./idempotency.js";
import {
  isDecimal,
  isNormalizedInstrument,
  isRfc3339,
  normalizeDirection,
  normalizeInstrument
} from "./validation.js";
import { SIGNAL_ENVELOPE_VERSION } from "./types.js";

import type {
  ConnectorDescriptor,
  NormalizationContext,
  NormalizationErrorCode,
  NormalizationResult,
  SignalConnector,
  SignalDirection,
  SignalEnvelope
} from "./types.js";

type UnknownRecord = Record<string, unknown>;
type NormalizationFailure = Extract<NormalizationResult, { readonly ok: false }>;
const INPUT_FIELDS = [
  "instrument",
  "symbol",
  "direction",
  "side",
  "messageId",
  "occurredAt",
  "entryPrice",
  "stopLoss",
  "takeProfits"
] as const;

export const SYNTHETIC_JSON_CONNECTOR: ConnectorDescriptor = Object.freeze({
  id: "reference.synthetic-json",
  name: "Synthetic JSON reference connector",
  version: "1.0.0",
  governance: "verified",
  capabilities: Object.freeze(["normalize"] as const)
});

function failure(
  code: NormalizationErrorCode,
  message: string,
  field?: string
): NormalizationFailure {
  return {
    ok: false,
    error: Object.freeze({
      code,
      message,
      retryable: false,
      ...(field === undefined ? {} : { field })
    })
  };
}

function parseInput(input: unknown): UnknownRecord | NormalizationFailure {
  let parsed = input;
  if (typeof input === "string") {
    try {
      parsed = JSON.parse(input) as unknown;
    } catch {
      return failure("INVALID_JSON", "Input must be valid JSON", "input");
    }
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return failure("INPUT_NOT_OBJECT", "Input must be a JSON object", "input");
  }

  try {
    const prototype = Object.getPrototypeOf(parsed) as unknown;
    if (prototype !== Object.prototype && prototype !== null) {
      return failure("INPUT_NOT_OBJECT", "Input must be a plain JSON object", "input");
    }

    // Snapshot only supported data properties without invoking getters. Unknown
    // source properties remain ignored, but exotic/proxied access fails closed.
    const record = Object.create(null) as UnknownRecord;
    for (const field of INPUT_FIELDS) {
      const descriptor = Object.getOwnPropertyDescriptor(parsed, field);
      if (descriptor === undefined) continue;
      if (!("value" in descriptor) || descriptor.enumerable !== true) {
        return failure("INPUT_NOT_OBJECT", "Input fields must be plain JSON data", "input");
      }
      record[field] = descriptor.value;
    }
    return record;
  } catch {
    return failure("INPUT_NOT_OBJECT", "Input could not be inspected safely", "input");
  }
}

function readInstrument(record: UnknownRecord): string | NormalizationFailure {
  const candidates = [record.instrument, record.symbol].filter((value) => value !== undefined);
  if (candidates.length === 0 || candidates.some((value) => value === "")) {
    return failure("INSTRUMENT_REQUIRED", "instrument is required", "instrument");
  }

  const normalized: string[] = [];
  for (const candidate of candidates) {
    if (typeof candidate !== "string") {
      return failure("INSTRUMENT_INVALID", "instrument must be a string", "instrument");
    }
    const instrument = normalizeInstrument(candidate);
    if (!isNormalizedInstrument(instrument)) {
      return failure("INSTRUMENT_INVALID", "instrument format is invalid", "instrument");
    }
    normalized.push(instrument);
  }

  if (new Set(normalized).size !== 1) {
    return failure(
      "INSTRUMENT_CONFLICT",
      "instrument and symbol must identify the same instrument",
      "instrument"
    );
  }
  return normalized[0] as string;
}

function readDirection(record: UnknownRecord): SignalDirection | NormalizationFailure {
  const candidates = [record.direction, record.side].filter((value) => value !== undefined);
  if (candidates.length === 0 || candidates.some((value) => value === "")) {
    return failure("DIRECTION_REQUIRED", "direction is required", "direction");
  }

  const normalized: SignalDirection[] = [];
  for (const candidate of candidates) {
    if (typeof candidate !== "string") {
      return failure("DIRECTION_UNSUPPORTED", "direction is unsupported", "direction");
    }
    const direction = normalizeDirection(candidate);
    if (direction === undefined) {
      return failure("DIRECTION_UNSUPPORTED", "direction is unsupported", "direction");
    }
    normalized.push(direction);
  }

  if (new Set(normalized).size !== 1) {
    return failure(
      "DIRECTION_CONFLICT",
      "direction and side must identify the same direction",
      "direction"
    );
  }
  return normalized[0] as SignalDirection;
}

function readOptionalMessageId(value: unknown): string | NormalizationFailure | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string" || value.trim() === "") {
    return failure("MESSAGE_ID_INVALID", "messageId must be a non-empty string", "messageId");
  }
  return value.trim();
}

function readOptionalDecimal(
  value: unknown,
  code: "ENTRY_PRICE_INVALID" | "STOP_LOSS_INVALID",
  field: "entryPrice" | "stopLoss"
): string | NormalizationFailure | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const candidate = typeof value === "number" && Number.isFinite(value) ? String(value) : value;
  if (!isDecimal(candidate)) return failure(code, `${field} must be a non-negative decimal`, field);
  return candidate;
}

function readTakeProfits(value: unknown): readonly string[] | NormalizationFailure {
  if (value === undefined || value === null) return Object.freeze([]);
  if (!Array.isArray(value)) {
    return failure("TAKE_PROFITS_INVALID", "takeProfits must be an array of decimals", "takeProfits");
  }

  const normalized: string[] = [];
  for (const item of value) {
    const candidate = typeof item === "number" && Number.isFinite(item) ? String(item) : item;
    if (!isDecimal(candidate)) {
      return failure("TAKE_PROFITS_INVALID", "takeProfits must contain only decimals", "takeProfits");
    }
    normalized.push(candidate);
  }
  return Object.freeze(normalized);
}

function isFailure(value: unknown): value is NormalizationFailure {
  return typeof value === "object" && value !== null && "ok" in value && value.ok === false;
}

function readReceivedAt(context: unknown): string | NormalizationFailure {
  if (typeof context !== "object" || context === null || Array.isArray(context)) {
    return failure("RECEIVED_AT_INVALID", "context.receivedAt must be RFC 3339", "receivedAt");
  }
  try {
    const descriptor = Object.getOwnPropertyDescriptor(context, "receivedAt");
    if (
      descriptor === undefined ||
      !("value" in descriptor) ||
      descriptor.enumerable !== true ||
      !isRfc3339(descriptor.value)
    ) {
      return failure("RECEIVED_AT_INVALID", "context.receivedAt must be RFC 3339", "receivedAt");
    }
    return descriptor.value;
  } catch {
    return failure("RECEIVED_AT_INVALID", "context.receivedAt could not be inspected", "receivedAt");
  }
}

export class SyntheticJsonConnector implements SignalConnector {
  readonly descriptor = SYNTHETIC_JSON_CONNECTOR;

  normalize(input: unknown, context: NormalizationContext): NormalizationResult {
    try {
      const receivedAt = readReceivedAt(context);
      if (isFailure(receivedAt)) return receivedAt;
      return this.normalizeChecked(input, receivedAt);
    } catch {
      return failure("INPUT_NOT_OBJECT", "Input could not be normalized safely", "input");
    }
  }

  private normalizeChecked(input: unknown, receivedAt: string): NormalizationResult {
    const parsed = parseInput(input);
    if (isFailure(parsed)) return parsed;

    const instrument = readInstrument(parsed);
    if (isFailure(instrument)) return instrument;

    const direction = readDirection(parsed);
    if (isFailure(direction)) return direction;

    const messageId = readOptionalMessageId(parsed.messageId);
    if (isFailure(messageId)) return messageId;

    const occurredAtValue = parsed.occurredAt ?? receivedAt;
    if (!isRfc3339(occurredAtValue)) {
      return failure("OCCURRED_AT_INVALID", "occurredAt must be RFC 3339", "occurredAt");
    }

    const entryPrice = readOptionalDecimal(parsed.entryPrice, "ENTRY_PRICE_INVALID", "entryPrice");
    if (isFailure(entryPrice)) return entryPrice;
    const stopLoss = readOptionalDecimal(parsed.stopLoss, "STOP_LOSS_INVALID", "stopLoss");
    if (isFailure(stopLoss)) return stopLoss;
    const takeProfits = readTakeProfits(parsed.takeProfits);
    if (isFailure(takeProfits)) return takeProfits;

    const idempotencyKey = createSignalIdempotencyKey({
      connectorId: this.descriptor.id,
      ...(messageId === undefined ? {} : { messageId }),
      instrument,
      direction,
      occurredAt: occurredAtValue,
      ...(entryPrice === undefined ? {} : { entryPrice }),
      ...(stopLoss === undefined ? {} : { stopLoss }),
      takeProfits
    });

    const source = Object.freeze({
      connectorId: this.descriptor.id,
      ...(messageId === undefined ? {} : { messageId })
    });
    const envelope: SignalEnvelope = Object.freeze({
      schemaVersion: SIGNAL_ENVELOPE_VERSION,
      idempotencyKey,
      source,
      instrument,
      direction,
      ...(entryPrice === undefined ? {} : { entryPrice }),
      ...(stopLoss === undefined ? {} : { stopLoss }),
      takeProfits,
      occurredAt: occurredAtValue,
      receivedAt
    });

    return { ok: true, envelope };
  }
}
