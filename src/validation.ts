import { createSignalIdempotencyKey } from "./idempotency.js";
import { SIGNAL_ENVELOPE_VERSION } from "./types.js";

import type { SignalDirection, SignalEnvelope } from "./types.js";

const RFC_3339 = /^(\d{4})-(\d{2})-(\d{2})[Tt](\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:[Zz]|([+-])(\d{2}):(\d{2}))$/u;
const DECIMAL = /^(?:0|[1-9]\d*)(?:\.\d+)?$/u;
const INSTRUMENT = /^[A-Z0-9][A-Z0-9._/-]{1,31}$/u;
const IDEMPOTENCY_KEY = /^sig_[a-f0-9]{64}$/u;
const CONNECTOR_ID = /^[a-z0-9]+(?:[.-][a-z0-9]+)*$/u;
const ENVELOPE_FIELDS = new Set([
  "schemaVersion",
  "idempotencyKey",
  "source",
  "instrument",
  "direction",
  "entryPrice",
  "stopLoss",
  "takeProfits",
  "occurredAt",
  "receivedAt"
]);
const SOURCE_FIELDS = new Set(["connectorId", "messageId"]);

export type EnvelopeValidationCode =
  | "ENVELOPE_SHAPE_INVALID"
  | "ENVELOPE_FIELD_UNEXPECTED"
  | "SCHEMA_VERSION_INVALID"
  | "IDEMPOTENCY_KEY_INVALID"
  | "IDEMPOTENCY_KEY_MISMATCH"
  | "SOURCE_SHAPE_INVALID"
  | "SOURCE_FIELD_UNEXPECTED"
  | "CONNECTOR_ID_INVALID"
  | "MESSAGE_ID_INVALID"
  | "INSTRUMENT_INVALID"
  | "DIRECTION_INVALID"
  | "ENTRY_PRICE_INVALID"
  | "STOP_LOSS_INVALID"
  | "TAKE_PROFITS_INVALID"
  | "OCCURRED_AT_INVALID"
  | "RECEIVED_AT_INVALID";

export type EnvelopeValidationResult =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly error: {
        readonly code: EnvelopeValidationCode;
        readonly message: string;
      };
    };

type ExactRecordResult =
  | { readonly ok: true; readonly record: Readonly<Record<string, unknown>> }
  | { readonly ok: false; readonly reason: "shape" | "unexpected" };

function readExactRecord(value: unknown, allowedFields: ReadonlySet<string>): ExactRecordResult {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { ok: false, reason: "shape" };
  }

  try {
    const prototype = Object.getPrototypeOf(value) as unknown;
    if (prototype !== Object.prototype && prototype !== null) {
      return { ok: false, reason: "shape" };
    }

    const record: Record<string, unknown> = {};
    for (const key of Reflect.ownKeys(value)) {
      if (typeof key !== "string" || !allowedFields.has(key)) {
        return { ok: false, reason: "unexpected" };
      }
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (descriptor === undefined || !("value" in descriptor) || descriptor.enumerable !== true) {
        return { ok: false, reason: "shape" };
      }
      record[key] = descriptor.value;
    }
    return { ok: true, record };
  } catch {
    return { ok: false, reason: "shape" };
  }
}

function isDenseDataArray(value: unknown): value is readonly unknown[] {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) return false;
  try {
    const keys = Reflect.ownKeys(value);
    if (keys.some((key) => typeof key !== "string")) return false;
    if (keys.length !== value.length + 1 || !keys.includes("length")) return false;
    for (let index = 0; index < value.length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
      if (descriptor === undefined || !("value" in descriptor) || descriptor.enumerable !== true) {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

function hasOwn(record: Readonly<Record<string, unknown>>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(record, key);
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    return leapYear ? 29 : 28;
  }
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

export function isRfc3339(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = RFC_3339.exec(value);
  if (match === null) return false;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const offsetSign = match[7] === "-" ? -1 : 1;
  const offsetHour = match[8] === undefined ? 0 : Number(match[8]);
  const offsetMinute = match[9] === undefined ? 0 : Number(match[9]);

  const validDateAndClock =
    month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    day <= daysInMonth(year, month) &&
    hour <= 23 &&
    minute <= 59 &&
    second <= 60 &&
    offsetHour <= 23 &&
    offsetMinute <= 59;
  if (!validDateAndClock) return false;
  if (second < 60) return true;

  const utcMinute = minute - offsetMinute * offsetSign;
  const utcHour = hour - offsetHour * offsetSign - (utcMinute < 0 ? 1 : 0);
  return (utcHour === 23 || utcHour === -1) && (utcMinute === 59 || utcMinute === -1);
}

export function isDecimal(value: unknown): value is string {
  return typeof value === "string" && DECIMAL.test(value);
}

export function normalizeInstrument(value: string): string {
  return value.trim().toUpperCase().replace(/[\s/._-]+/gu, "");
}

export function isNormalizedInstrument(value: unknown): value is string {
  return typeof value === "string" && INSTRUMENT.test(value);
}

export function normalizeDirection(value: string): SignalDirection | undefined {
  const normalized = value.trim().toUpperCase();
  if (["BUY", "LONG", "BULLISH"].includes(normalized)) return "BUY";
  if (["SELL", "SHORT", "BEARISH"].includes(normalized)) return "SELL";
  return undefined;
}

function invalid(code: EnvelopeValidationCode, message: string): EnvelopeValidationResult {
  return { ok: false, error: { code, message } };
}

export function validateSignalEnvelope(value: unknown): EnvelopeValidationResult {
  const inspectedEnvelope = readExactRecord(value, ENVELOPE_FIELDS);
  if (!inspectedEnvelope.ok) {
    return inspectedEnvelope.reason === "unexpected"
      ? invalid("ENVELOPE_FIELD_UNEXPECTED", "Envelope contains unsupported properties")
      : invalid("ENVELOPE_SHAPE_INVALID", "Envelope must be a plain data object");
  }

  const envelope = inspectedEnvelope.record;
  if (envelope.schemaVersion !== SIGNAL_ENVELOPE_VERSION) {
    return invalid("SCHEMA_VERSION_INVALID", "Envelope schemaVersion is unsupported");
  }
  if (typeof envelope.idempotencyKey !== "string" || !IDEMPOTENCY_KEY.test(envelope.idempotencyKey)) {
    return invalid("IDEMPOTENCY_KEY_INVALID", "Envelope idempotencyKey is invalid");
  }
  const inspectedSource = readExactRecord(envelope.source, SOURCE_FIELDS);
  if (!inspectedSource.ok) {
    return inspectedSource.reason === "unexpected"
      ? invalid("SOURCE_FIELD_UNEXPECTED", "Envelope source contains unsupported properties")
      : invalid("SOURCE_SHAPE_INVALID", "Envelope source must be a plain data object");
  }
  const source = inspectedSource.record;
  if (typeof source.connectorId !== "string" || !CONNECTOR_ID.test(source.connectorId)) {
    return invalid("CONNECTOR_ID_INVALID", "Envelope source connectorId is invalid");
  }
  if (
    hasOwn(source, "messageId") &&
    (typeof source.messageId !== "string" ||
      source.messageId.trim() === "" ||
      source.messageId !== source.messageId.trim())
  ) {
    return invalid("MESSAGE_ID_INVALID", "Envelope source messageId is invalid");
  }
  if (!isNormalizedInstrument(envelope.instrument)) {
    return invalid("INSTRUMENT_INVALID", "Envelope instrument is invalid");
  }
  if (envelope.direction !== "BUY" && envelope.direction !== "SELL") {
    return invalid("DIRECTION_INVALID", "Envelope direction is invalid");
  }
  if (hasOwn(envelope, "entryPrice") && !isDecimal(envelope.entryPrice)) {
    return invalid("ENTRY_PRICE_INVALID", "Envelope entryPrice is invalid");
  }
  if (hasOwn(envelope, "stopLoss") && !isDecimal(envelope.stopLoss)) {
    return invalid("STOP_LOSS_INVALID", "Envelope stopLoss is invalid");
  }
  if (!isDenseDataArray(envelope.takeProfits) || envelope.takeProfits.some((item) => !isDecimal(item))) {
    return invalid("TAKE_PROFITS_INVALID", "Envelope takeProfits is invalid");
  }
  if (!isRfc3339(envelope.occurredAt)) {
    return invalid("OCCURRED_AT_INVALID", "Envelope occurredAt is invalid");
  }
  if (!isRfc3339(envelope.receivedAt)) {
    return invalid("RECEIVED_AT_INVALID", "Envelope receivedAt is invalid");
  }

  const expectedIdempotencyKey = createSignalIdempotencyKey({
    connectorId: source.connectorId,
    ...(typeof source.messageId === "string" ? { messageId: source.messageId } : {}),
    instrument: envelope.instrument,
    direction: envelope.direction,
    occurredAt: envelope.occurredAt,
    ...(typeof envelope.entryPrice === "string" ? { entryPrice: envelope.entryPrice } : {}),
    ...(typeof envelope.stopLoss === "string" ? { stopLoss: envelope.stopLoss } : {}),
    takeProfits: envelope.takeProfits as readonly string[]
  });
  if (envelope.idempotencyKey !== expectedIdempotencyKey) {
    return invalid(
      "IDEMPOTENCY_KEY_MISMATCH",
      "Envelope idempotencyKey does not match its semantic identity"
    );
  }
  return { ok: true };
}
