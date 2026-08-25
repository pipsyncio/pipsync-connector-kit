import { validateSignalEnvelope } from "./validation.js";

import type {
  ConnectorDescriptor,
  NormalizationContext,
  NormalizationErrorCode,
  NormalizationResult,
  SignalConnector,
  SignalDirection
} from "./types.js";

export type ConnectorConformanceCase = ValidConnectorCase | InvalidConnectorCase;

export interface ValidConnectorCase {
  readonly kind: "valid";
  readonly name: string;
  readonly input: unknown;
  readonly context: NormalizationContext;
  readonly expected: {
    readonly instrument: string;
    readonly direction: SignalDirection;
  };
}

export interface InvalidConnectorCase {
  readonly kind: "invalid";
  readonly name: string;
  readonly input: unknown;
  readonly context: NormalizationContext;
  readonly expectedErrorCode: NormalizationErrorCode;
}

export interface ConformanceFailure {
  readonly caseName: string;
  readonly check: string;
  readonly message: string;
}

export interface ConformanceReport {
  readonly connector: ConnectorDescriptor;
  readonly passed: boolean;
  readonly checks: number;
  readonly failures: readonly ConformanceFailure[];
}

const CONNECTOR_ID = /^[a-z0-9]+(?:[.-][a-z0-9]+)*$/u;
const SEMVER = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-(?:(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/u;
const DESCRIPTOR_FIELDS = new Set(["id", "name", "version", "governance", "capabilities"]);
const RESULT_FIELDS = new Set(["ok", "envelope", "error"]);
const ERROR_FIELDS = new Set(["code", "message", "field", "retryable"]);
const NORMALIZATION_ERROR_CODES = new Set<NormalizationErrorCode>([
  "INVALID_JSON",
  "INPUT_NOT_OBJECT",
  "INSTRUMENT_REQUIRED",
  "INSTRUMENT_INVALID",
  "INSTRUMENT_CONFLICT",
  "DIRECTION_REQUIRED",
  "DIRECTION_UNSUPPORTED",
  "DIRECTION_CONFLICT",
  "MESSAGE_ID_INVALID",
  "OCCURRED_AT_INVALID",
  "RECEIVED_AT_INVALID",
  "ENTRY_PRICE_INVALID",
  "STOP_LOSS_INVALID",
  "TAKE_PROFITS_INVALID"
]);

type ExactRecordResult =
  | { readonly ok: true; readonly record: Readonly<Record<string, unknown>> }
  | { readonly ok: false };

function readExactRecord(value: unknown, allowedFields: ReadonlySet<string>): ExactRecordResult {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return { ok: false };
  try {
    const prototype = Object.getPrototypeOf(value) as unknown;
    if (prototype !== Object.prototype && prototype !== null) return { ok: false };
    const record: Record<string, unknown> = {};
    for (const key of Reflect.ownKeys(value)) {
      if (typeof key !== "string" || !allowedFields.has(key)) return { ok: false };
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (descriptor === undefined || !("value" in descriptor) || descriptor.enumerable !== true) {
        return { ok: false };
      }
      record[key] = descriptor.value;
    }
    return { ok: true, record };
  } catch {
    return { ok: false };
  }
}

function hasExactKeys(record: Readonly<Record<string, unknown>>, keys: readonly string[]): boolean {
  const actual = Object.keys(record).sort();
  return actual.length === keys.length && actual.every((key, index) => key === [...keys].sort()[index]);
}

function hasExactResultShape(value: unknown): boolean {
  const inspected = readExactRecord(value, RESULT_FIELDS);
  if (!inspected.ok) return false;
  const result = inspected.record;
  if (result.ok === true) {
    return hasExactKeys(result, ["ok", "envelope"]);
  }
  if (result.ok !== false || !hasExactKeys(result, ["ok", "error"])) return false;

  const inspectedError = readExactRecord(result.error, ERROR_FIELDS);
  if (!inspectedError.ok) return false;
  const error = inspectedError.record;
  const expectedKeys = error.field === undefined
    ? ["code", "message", "retryable"]
    : ["code", "field", "message", "retryable"];
  return (
    hasExactKeys(error, expectedKeys) &&
    typeof error.code === "string" &&
    NORMALIZATION_ERROR_CODES.has(error.code as NormalizationErrorCode) &&
    typeof error.message === "string" &&
    error.message.trim() !== "" &&
    (error.field === undefined || (typeof error.field === "string" && error.field.trim() !== "")) &&
    error.retryable === false
  );
}

function hasExactDescriptorShape(value: unknown): boolean {
  const inspected = readExactRecord(value, DESCRIPTOR_FIELDS);
  if (!inspected.ok || !hasExactKeys(inspected.record, [...DESCRIPTOR_FIELDS])) return false;
  const capabilities = inspected.record.capabilities;
  if (!Array.isArray(capabilities) || Object.getPrototypeOf(capabilities) !== Array.prototype) return false;
  return (
    Reflect.ownKeys(capabilities).every(
      (key) => typeof key === "string" && (key === "length" || key === "0")
    ) &&
    capabilities.length === 1 &&
    capabilities[0] === "normalize"
  );
}

function semanticIdentity(envelope: Extract<NormalizationResult, { readonly ok: true }>["envelope"]): string {
  if (envelope.source.messageId !== undefined) {
    return JSON.stringify(["message", envelope.source.connectorId, envelope.source.messageId]);
  }
  return JSON.stringify([
    "content",
    envelope.source.connectorId,
    envelope.instrument,
    envelope.direction,
    envelope.occurredAt,
    envelope.entryPrice ?? null,
    envelope.stopLoss ?? null,
    envelope.takeProfits
  ]);
}

function snapshot(value: unknown): string {
  if (value === undefined) return "undefined";
  return JSON.stringify(value) ?? "undefined";
}

function cloneFixture<T>(value: T): T {
  return structuredClone(value);
}

export async function runConnectorConformance(
  connector: SignalConnector,
  cases: readonly ConnectorConformanceCase[]
): Promise<ConformanceReport> {
  const failures: ConformanceFailure[] = [];
  let checks = 0;
  const identityByKey = new Map<string, string>();
  const keyByIdentity = new Map<string, string>();

  const check = (condition: boolean, caseName: string, checkName: string, message: string): void => {
    checks += 1;
    if (!condition) failures.push({ caseName, check: checkName, message });
  };

  const descriptor = connector.descriptor;
  check(
    hasExactDescriptorShape(descriptor),
    "descriptor",
    "shape",
    "Connector descriptor contains unsupported or malformed properties"
  );
  check(
    typeof descriptor.id === "string" && CONNECTOR_ID.test(descriptor.id),
    "descriptor",
    "id",
    "Connector ID is invalid"
  );
  check(
    typeof descriptor.name === "string" && descriptor.name.trim() !== "",
    "descriptor",
    "name",
    "Connector name is required"
  );
  check(
    typeof descriptor.version === "string" && SEMVER.test(descriptor.version),
    "descriptor",
    "version",
    "Connector version is not SemVer"
  );
  check(
    ["verified", "community", "experimental"].includes(descriptor.governance),
    "descriptor",
    "governance",
    "Connector governance level is invalid"
  );
  check(
    Array.isArray(descriptor.capabilities) &&
      descriptor.capabilities.length === 1 &&
      descriptor.capabilities[0] === "normalize",
    "descriptor",
    "capabilities",
    "Connectors may expose only the normalize capability"
  );

  for (const testCase of cases) {
    const firstInput = cloneFixture(testCase.input);
    const secondInput = cloneFixture(testCase.input);
    const beforeFirst = snapshot(firstInput);
    const beforeSecond = snapshot(secondInput);

    let first: NormalizationResult;
    let second: NormalizationResult;
    try {
      first = await connector.normalize(firstInput, { ...testCase.context });
      second = await connector.normalize(secondInput, { ...testCase.context });
    } catch (error) {
      failures.push({
        caseName: testCase.name,
        check: "no-throw",
        message: `normalize threw ${error instanceof Error ? error.name : "a non-Error value"}`
      });
      checks += 1;
      continue;
    }

    check(snapshot(firstInput) === beforeFirst, testCase.name, "input-immutable", "First input was mutated");
    check(snapshot(secondInput) === beforeSecond, testCase.name, "input-immutable", "Second input was mutated");
    check(snapshot(first) === snapshot(second), testCase.name, "deterministic", "Repeated output differs");
    const firstShapeValid = hasExactResultShape(first);
    const secondShapeValid = hasExactResultShape(second);
    check(
      firstShapeValid,
      testCase.name,
      "result-shape",
      "First result contains unsupported or malformed properties"
    );
    check(
      secondShapeValid,
      testCase.name,
      "result-shape",
      "Second result contains unsupported or malformed properties"
    );
    if (!firstShapeValid || !secondShapeValid) continue;

    if (testCase.kind === "valid") {
      check(first.ok, testCase.name, "valid-result", "Valid case returned an error");
      if (first.ok) {
        const validation = validateSignalEnvelope(first.envelope);
        check(validation.ok, testCase.name, "envelope-valid", "Envelope failed runtime validation");
        if (validation.ok || validation.error.code === "IDEMPOTENCY_KEY_MISMATCH") {
          const identity = semanticIdentity(first.envelope);
          const priorIdentity = identityByKey.get(first.envelope.idempotencyKey);
          check(
            priorIdentity === undefined || priorIdentity === identity,
            testCase.name,
            "idempotency-unique",
            "One idempotency key represents different semantic identities"
          );
          const priorKey = keyByIdentity.get(identity);
          check(
            priorKey === undefined || priorKey === first.envelope.idempotencyKey,
            testCase.name,
            "idempotency-stable",
            "One semantic identity produced different idempotency keys"
          );
          identityByKey.set(first.envelope.idempotencyKey, identity);
          keyByIdentity.set(identity, first.envelope.idempotencyKey);
        }
        check(
          first.envelope.source.connectorId === descriptor.id,
          testCase.name,
          "connector-scope",
          "Envelope connectorId differs from descriptor"
        );
        check(
          first.envelope.instrument === testCase.expected.instrument,
          testCase.name,
          "instrument",
          "Normalized instrument differs from expected"
        );
        check(
          first.envelope.direction === testCase.expected.direction,
          testCase.name,
          "direction",
          "Normalized direction differs from expected"
        );
      }
    } else {
      check(!first.ok, testCase.name, "invalid-result", "Invalid case returned an envelope");
      if (!first.ok) {
        check(
          first.error.code === testCase.expectedErrorCode,
          testCase.name,
          "error-code",
          `Expected ${testCase.expectedErrorCode}, received ${first.error.code}`
        );
        check(first.error.retryable === false, testCase.name, "fail-closed", "Error must not be retryable");
      }
    }
  }

  return Object.freeze({
    connector: descriptor,
    passed: failures.length === 0,
    checks,
    failures: Object.freeze(failures)
  });
}

export class ConnectorConformanceError extends Error {
  readonly report: ConformanceReport;

  constructor(report: ConformanceReport) {
    const summary = report.failures
      .map((failure) => `${failure.caseName}/${failure.check}: ${failure.message}`)
      .join("; ");
    super(`Connector conformance failed: ${summary}`);
    this.name = "ConnectorConformanceError";
    this.report = report;
  }
}

export async function assertConnectorConformance(
  connector: SignalConnector,
  cases: readonly ConnectorConformanceCase[]
): Promise<ConformanceReport> {
  const report = await runConnectorConformance(connector, cases);
  if (!report.passed) throw new ConnectorConformanceError(report);
  return report;
}
