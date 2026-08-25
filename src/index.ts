export {
  ConnectorConformanceError,
  assertConnectorConformance,
  runConnectorConformance
} from "./conformance.js";
export { createSignalIdempotencyKey } from "./idempotency.js";
export { PaperSink } from "./paper-sink.js";
export { SYNTHETIC_JSON_CONNECTOR, SyntheticJsonConnector } from "./reference-connector.js";
export {
  PIPSYNC_SIGNAL_V1_VERSION,
  toPipsyncSignalV1,
  validatePipsyncSignalV1
} from "./signal-v1-adapter.js";
export { SIGNAL_ENVELOPE_VERSION } from "./types.js";
export { validateSignalEnvelope } from "./validation.js";

export type {
  ConformanceFailure,
  ConformanceReport,
  ConnectorConformanceCase,
  InvalidConnectorCase,
  ValidConnectorCase
} from "./conformance.js";
export type { SignalIdentity } from "./idempotency.js";
export type { PaperReceipt, PaperSubmitResult } from "./paper-sink.js";
export type {
  PipsyncSignalV1,
  PipsyncSignalV1AdapterResult,
  PipsyncSignalV1Metadata,
  PipsyncSignalV1ValidationCode,
  PipsyncSignalV1ValidationResult
} from "./signal-v1-adapter.js";
export type {
  ConnectorDescriptor,
  ConnectorGovernance,
  JsonPrimitive,
  JsonValue,
  MaybePromise,
  NormalizationContext,
  NormalizationError,
  NormalizationErrorCode,
  NormalizationResult,
  SignalConnector,
  SignalDirection,
  SignalEnvelope
} from "./types.js";
export type {
  EnvelopeValidationCode,
  EnvelopeValidationResult
} from "./validation.js";
