import { SdkError } from "./errors.js";

interface QueueEntry<T> {
  value: T;
  bytes: number;
}

export class BoundedEventQueue<T> implements AsyncIterable<T> {
  readonly #maxDataBytes: number;
  readonly #entries: QueueEntry<T>[] = [];
  #dataBytes = 0;
  #closed = false;
  #consumed = false;
  #waiting: (() => void) | undefined;

  constructor(maxDataBytes: number) {
    this.#maxDataBytes = maxDataBytes;
  }

  pushData(value: T): { accepted: boolean; bytes: number } {
    const bytes = new TextEncoder().encode(JSON.stringify(value)).byteLength;
    if (this.#closed || this.#dataBytes + bytes > this.#maxDataBytes) {
      return { accepted: false, bytes };
    }
    this.#entries.push({ value, bytes });
    this.#dataBytes += bytes;
    this.#wake();
    return { accepted: true, bytes };
  }

  pushControl(value: T): void {
    if (this.#closed) return;
    this.#entries.push({ value, bytes: 0 });
    this.#wake();
  }

  close(): void {
    this.#closed = true;
    this.#wake();
  }

  [Symbol.asyncIterator](): AsyncIterator<T> {
    if (this.#consumed) {
      throw new SdkError(
        "EVENT_STREAM_ALREADY_CONSUMED",
        "Run events support one iterator consumer.",
      );
    }
    this.#consumed = true;

    return {
      next: async () => {
        while (this.#entries.length === 0 && !this.#closed) {
          await new Promise<void>((resolve) => {
            this.#waiting = resolve;
          });
        }

        const entry = this.#entries.shift();
        if (entry === undefined) return { done: true, value: undefined };
        this.#dataBytes -= entry.bytes;
        return { done: false, value: entry.value };
      },
    };
  }

  #wake(): void {
    const waiting = this.#waiting;
    this.#waiting = undefined;
    waiting?.();
  }
}
