export const SIGNAL_ENVELOPE_VERSION = "pipsync.signal-envelope.v1" as const;

export type ConnectorGovernance = "verified" | "community" | "experimental";
export type SignalDirection = "BUY" | "SELL";

export interface ConnectorDescriptor {
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly governance: ConnectorGovernance;
  readonly capabilities: readonly ["normalize"];
}

export interface NormalizationContext {
  /**
   * An explicit RFC 3339 time supplied by the authenticated host. Connectors
   * must not read the system clock, which keeps retries deterministic.
   */
  readonly receivedAt: string;
}

export interface SignalEnvelope {
  readonly schemaVersion: typeof SIGNAL_ENVELOPE_VERSION;
  readonly idempotencyKey: `sig_${string}`;
  readonly source: {
    readonly connectorId: string;
    readonly messageId?: string;
  };
  readonly instrument: string;
  readonly direction: SignalDirection;
  readonly entryPrice?: string;
  readonly stopLoss?: string;
  readonly takeProfits: readonly string[];
  readonly occurredAt: string;
  readonly receivedAt: string;
}

export type NormalizationErrorCode =
  | "INVALID_JSON"
  | "INPUT_NOT_OBJECT"
  | "INSTRUMENT_REQUIRED"
  | "INSTRUMENT_INVALID"
  | "INSTRUMENT_CONFLICT"
  | "DIRECTION_REQUIRED"
  | "DIRECTION_UNSUPPORTED"
  | "DIRECTION_CONFLICT"
  | "MESSAGE_ID_INVALID"
  | "OCCURRED_AT_INVALID"
  | "RECEIVED_AT_INVALID"
  | "ENTRY_PRICE_INVALID"
  | "STOP_LOSS_INVALID"
  | "TAKE_PROFITS_INVALID";

export interface NormalizationError {
  readonly code: NormalizationErrorCode;
  readonly message: string;
  readonly field?: string;
  readonly retryable: false;
}

export type NormalizationResult =
  | { readonly ok: true; readonly envelope: SignalEnvelope }
  | { readonly ok: false; readonly error: NormalizationError };

export type MaybePromise<T> = T | Promise<T>;

export interface SignalConnector {
  readonly descriptor: ConnectorDescriptor;
  normalize(input: unknown, context: NormalizationContext): MaybePromise<NormalizationResult>;
}

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | readonly JsonValue[] | { readonly [key: string]: JsonValue };
