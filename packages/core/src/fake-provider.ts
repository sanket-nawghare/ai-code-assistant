import { SdkError } from "./errors.js";
import type {
  ProviderAdapter,
  ProviderCapabilities,
  ProviderEvent,
  ProviderRequest,
  SerializedSdkError,
  UsageSummary,
} from "./types.js";

export type FakeProviderFixture =
  | {
      type: "success";
      chunks: readonly string[];
      usage?: Partial<UsageSummary>;
    }
  | {
      type: "slow";
      chunks: readonly string[];
      delayMs: number;
      usage?: Partial<UsageSummary>;
    }
  | {
      type: "failure";
      error: SerializedSdkError;
    };

function abortableDelay(
  milliseconds: number,
  signal: AbortSignal,
): Promise<void> {
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, milliseconds);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(signal.reason);
      },
      { once: true },
    );
  });
}

export class DeterministicFakeProvider implements ProviderAdapter {
  readonly kind = "deterministic-fake";
  readonly requests: ProviderRequest[] = [];
  disposeCount = 0;
  readonly #fixture: FakeProviderFixture;

  constructor(fixture: FakeProviderFixture) {
    this.#fixture = fixture;
  }

  async capabilities(): Promise<ProviderCapabilities> {
    return { contractVersion: 1, streaming: true };
  }

  async *stream(
    request: ProviderRequest,
    signal: AbortSignal,
  ): AsyncIterable<ProviderEvent> {
    this.requests.push(Object.freeze({ ...request }));
    if (this.#fixture.type === "failure") {
      const { error } = this.#fixture;
      throw new SdkError(error.code, error.message, {
        retryable: error.retryable,
        ...(error.userAction === undefined
          ? {}
          : { userAction: error.userAction }),
        ...(error.details === undefined ? {} : { details: error.details }),
      });
    }

    for (const chunk of this.#fixture.chunks) {
      if (this.#fixture.type === "slow") {
        await abortableDelay(this.#fixture.delayMs, signal);
      }
      if (signal.aborted) throw signal.reason;
      yield { type: "text.delta", text: chunk };
    }
    if (this.#fixture.usage !== undefined) {
      yield { type: "usage", usage: this.#fixture.usage };
    }
    yield { type: "completed" };
  }

  async dispose(): Promise<void> {
    this.disposeCount += 1;
  }
}
