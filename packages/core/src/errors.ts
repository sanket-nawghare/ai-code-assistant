import type { SdkErrorCode, SerializedSdkError } from "./types.js";

export class SdkError extends Error {
  readonly code: SdkErrorCode;
  readonly retryable: boolean;
  readonly userAction: string | undefined;
  readonly details:
    | Readonly<Record<string, string | number | boolean>>
    | undefined;

  constructor(
    code: SdkErrorCode,
    message: string,
    options: {
      retryable?: boolean;
      userAction?: string;
      details?: Readonly<Record<string, string | number | boolean>>;
    } = {},
  ) {
    super(message);
    this.name = "SdkError";
    this.code = code;
    this.retryable = options.retryable ?? false;
    this.userAction = options.userAction;
    this.details = options.details;
  }

  toJSON(): SerializedSdkError {
    return {
      code: this.code,
      message: this.message,
      retryable: this.retryable,
      ...(this.userAction === undefined ? {} : { userAction: this.userAction }),
      ...(this.details === undefined ? {} : { details: this.details }),
    };
  }
}

export function normalizeError(error: unknown): SdkError {
  if (error instanceof SdkError) return error;
  return new SdkError("ADAPTER_FAILURE", "An adapter operation failed.");
}
