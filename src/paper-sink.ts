import { createPaperId } from "./idempotency.js";
import { validateSignalEnvelope } from "./validation.js";

import type { SignalDirection, SignalEnvelope } from "./types.js";
import type { EnvelopeValidationCode } from "./validation.js";

export interface PaperReceipt {
  readonly paperId: `PAPER-${string}`;
  readonly mode: "paper";
  readonly status: "accepted";
  readonly idempotencyKey: `sig_${string}`;
  readonly connectorId: string;
  readonly sourceMessageId?: string;
  readonly instrument: string;
  readonly direction: SignalDirection;
  readonly recordedAt: string;
}

export type PaperSubmitResult =
  | {
      readonly ok: true;
      readonly duplicate: boolean;
      readonly receipt: PaperReceipt;
    }
  | {
      readonly ok: false;
      readonly error: {
        readonly code: "PAPER_ENVELOPE_REJECTED";
        readonly validationCode: EnvelopeValidationCode;
        readonly message: string;
      };
    };

/**
 * An in-memory, same-process sink for examples and tests. It neither simulates
 * fills nor performs I/O. Duplicate claims return the immutable first receipt.
 */
export class PaperSink {
  readonly #receipts = new Map<string, PaperReceipt>();

  get receiptCount(): number {
    return this.#receipts.size;
  }

  submit(envelope: SignalEnvelope): PaperSubmitResult {
    const validation = validateSignalEnvelope(envelope);
    if (!validation.ok) {
      return {
        ok: false,
        error: {
          code: "PAPER_ENVELOPE_REJECTED",
          validationCode: validation.error.code,
          message: "PaperSink rejected an invalid signal envelope"
        }
      };
    }

    const existing = this.#receipts.get(envelope.idempotencyKey);
    if (existing !== undefined) {
      return { ok: true, duplicate: true, receipt: existing };
    }

    const receipt: PaperReceipt = Object.freeze({
      paperId: createPaperId(envelope.idempotencyKey),
      mode: "paper",
      status: "accepted",
      idempotencyKey: envelope.idempotencyKey,
      connectorId: envelope.source.connectorId,
      ...(envelope.source.messageId === undefined
        ? {}
        : { sourceMessageId: envelope.source.messageId }),
      instrument: envelope.instrument,
      direction: envelope.direction,
      recordedAt: envelope.receivedAt
    });

    this.#receipts.set(envelope.idempotencyKey, receipt);
    return { ok: true, duplicate: false, receipt };
  }
}
