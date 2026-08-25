import { isDecimal, isRfc3339, validateSignalEnvelope } from "./validation.js";

import type { SignalDirection, SignalEnvelope } from "./types.js";
import type { EnvelopeValidationCode } from "./validation.js";

export const PIPSYNC_SIGNAL_V1_VERSION = "pipsync.signal.v1" as const;

const UUID = /^(?:urn:uuid:)?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
const SIGNAL_INSTRUMENT = /^[A-Z0-9][A-Z0-9._/-]{2,31}$/u;
const SIGNAL_FIELDS = new Set([
  "schemaVersion",
  "id",
  "instrument",
  "direction",
  "entryPrice",
  "stopLoss",
  "takeProfits",
  "channelName",
  "providerName",
  "status",
  "receivedAt"
]);
const ADAPTER_METADATA_FIELDS = new Set(["id", "channelName", "providerName", "status"]);

export interface PipsyncSignalV1 {
  readonly schemaVersion: typeof PIPSYNC_SIGNAL_V1_VERSION;
  readonly id: string;
  readonly instrument: string;
  readonly direction: SignalDirection;
  readonly entryPrice: string;
  readonly stopLoss?: string | null;
  readonly takeProfits: readonly string[];
  readonly channelName: string;
  readonly providerName?: string | null;
  readonly status?: string | null;
  readonly receivedAt: string;
}

export interface PipsyncSignalV1Metadata {
  readonly id: string;
  readonly channelName: string;
  readonly providerName?: string | null;
  readonly status?: string | null;
}

export type PipsyncSignalV1ValidationCode =
  | "SIGNAL_SHAPE_INVALID"
  | "SIGNAL_FIELD_UNEXPECTED"
  | "SCHEMA_VERSION_INVALID"
  | "ID_INVALID"
  | "INSTRUMENT_INVALID"
  | "DIRECTION_INVALID"
  | "ENTRY_PRICE_INVALID"
  | "STOP_LOSS_INVALID"
  | "TAKE_PROFITS_INVALID"
  | "CHANNEL_NAME_INVALID"
  | "PROVIDER_NAME_INVALID"
  | "STATUS_INVALID"
  | "RECEIVED_AT_INVALID";

export type PipsyncSignalV1ValidationResult =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly error: {
        readonly code: PipsyncSignalV1ValidationCode;
        readonly message: string;
      };
    };

export type PipsyncSignalV1AdapterResult =
  | { readonly ok: true; readonly signal: PipsyncSignalV1 }
  | {
      readonly ok: false;
      readonly error: {
        readonly code: "ENVELOPE_INVALID" | "ENTRY_PRICE_REQUIRED" | "METADATA_INVALID";
        readonly message: string;
        readonly validationCode?: EnvelopeValidationCode | PipsyncSignalV1ValidationCode;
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

function stringLength(value: string): number {
  return [...value].length;
}

function invalid(
  code: PipsyncSignalV1ValidationCode,
  message: string
): PipsyncSignalV1ValidationResult {
  return { ok: false, error: { code, message } };
}

function isOptionalBoundedString(
  record: Readonly<Record<string, unknown>>,
  key: "providerName" | "status",
  maximum: number
): boolean {
  if (!hasOwn(record, key)) return true;
  const value = record[key];
  return (
    value === null ||
    (typeof value === "string" && stringLength(value) >= 1 && stringLength(value) <= maximum)
  );
}

/** Validate the exact standalone `pipsync.signal.v1` JSON Schema shape. */
export function validatePipsyncSignalV1(value: unknown): PipsyncSignalV1ValidationResult {
  const inspected = readExactRecord(value, SIGNAL_FIELDS);
  if (!inspected.ok) {
    return inspected.reason === "unexpected"
      ? invalid("SIGNAL_FIELD_UNEXPECTED", "Signal contains unsupported properties")
      : invalid("SIGNAL_SHAPE_INVALID", "Signal must be a plain data object");
  }
  const signal = inspected.record;

  if (signal.schemaVersion !== PIPSYNC_SIGNAL_V1_VERSION) {
    return invalid("SCHEMA_VERSION_INVALID", "Signal schemaVersion is unsupported");
  }
  if (typeof signal.id !== "string" || !UUID.test(signal.id)) {
    return invalid("ID_INVALID", "Signal id must be a UUID");
  }
  if (typeof signal.instrument !== "string" || !SIGNAL_INSTRUMENT.test(signal.instrument)) {
    return invalid("INSTRUMENT_INVALID", "Signal instrument is invalid");
  }
  if (signal.direction !== "BUY" && signal.direction !== "SELL") {
    return invalid("DIRECTION_INVALID", "Signal direction is invalid");
  }
  if (!isDecimal(signal.entryPrice)) {
    return invalid("ENTRY_PRICE_INVALID", "Signal entryPrice is invalid");
  }
  if (
    hasOwn(signal, "stopLoss") &&
    signal.stopLoss !== null &&
    !isDecimal(signal.stopLoss)
  ) {
    return invalid("STOP_LOSS_INVALID", "Signal stopLoss is invalid");
  }
  if (
    !isDenseDataArray(signal.takeProfits) ||
    signal.takeProfits.length > 20 ||
    signal.takeProfits.some((item) => !isDecimal(item)) ||
    new Set(signal.takeProfits).size !== signal.takeProfits.length
  ) {
    return invalid("TAKE_PROFITS_INVALID", "Signal takeProfits is invalid");
  }
  if (
    typeof signal.channelName !== "string" ||
    stringLength(signal.channelName) < 1 ||
    stringLength(signal.channelName) > 120
  ) {
    return invalid("CHANNEL_NAME_INVALID", "Signal channelName is invalid");
  }
  if (!isOptionalBoundedString(signal, "providerName", 120)) {
    return invalid("PROVIDER_NAME_INVALID", "Signal providerName is invalid");
  }
  if (!isOptionalBoundedString(signal, "status", 64)) {
    return invalid("STATUS_INVALID", "Signal status is invalid");
  }
  if (!isRfc3339(signal.receivedAt)) {
    return invalid("RECEIVED_AT_INVALID", "Signal receivedAt is invalid");
  }
  return { ok: true };
}

/**
 * Convert the normalization-stage envelope into the separate public
 * `pipsync.signal.v1` interchange contract. Required API fields are supplied
 * explicitly; incomplete envelopes fail closed.
 */
export function toPipsyncSignalV1(
  envelope: SignalEnvelope,
  metadata: PipsyncSignalV1Metadata
): PipsyncSignalV1AdapterResult {
  const envelopeValidation = validateSignalEnvelope(envelope);
  if (!envelopeValidation.ok) {
    return {
      ok: false,
      error: {
        code: "ENVELOPE_INVALID",
        message: "Cannot adapt an invalid signal envelope",
        validationCode: envelopeValidation.error.code
      }
    };
  }
  if (envelope.entryPrice === undefined) {
    return {
      ok: false,
      error: {
        code: "ENTRY_PRICE_REQUIRED",
        message: "pipsync.signal.v1 requires entryPrice"
      }
    };
  }

  const inspectedMetadata = readExactRecord(metadata, ADAPTER_METADATA_FIELDS);
  if (!inspectedMetadata.ok) {
    return {
      ok: false,
      error: {
        code: "METADATA_INVALID",
        message: "Signal adapter metadata is invalid"
      }
    };
  }
  const metadataRecord = inspectedMetadata.record;
  const candidate: Record<string, unknown> = {
    schemaVersion: PIPSYNC_SIGNAL_V1_VERSION,
    id: metadataRecord.id,
    instrument: envelope.instrument,
    direction: envelope.direction,
    entryPrice: envelope.entryPrice,
    stopLoss: envelope.stopLoss ?? null,
    takeProfits: [...envelope.takeProfits],
    channelName: metadataRecord.channelName,
    receivedAt: envelope.receivedAt,
    ...(hasOwn(metadataRecord, "providerName")
      ? { providerName: metadataRecord.providerName }
      : {}),
    ...(hasOwn(metadataRecord, "status") ? { status: metadataRecord.status } : {})
  };

  const signalValidation = validatePipsyncSignalV1(candidate);
  if (!signalValidation.ok) {
    return {
      ok: false,
      error: {
        code: "METADATA_INVALID",
        message: "Adapted pipsync.signal.v1 object is invalid",
        validationCode: signalValidation.error.code
      }
    };
  }

  const signal = Object.freeze({
    ...candidate,
    takeProfits: Object.freeze([...(candidate.takeProfits as readonly string[])])
  }) as unknown as PipsyncSignalV1;
  return { ok: true, signal };
}
