# Library foundation API

The foundation SDK is host-neutral. Applications import the package root,
inject provider and workspace adapters, create an assistant, create a session,
and then start one run at a time per session. Importing core performs no network,
filesystem, environment, or process work.

```ts
import {
  createAssistant,
  DeterministicFakeProvider,
  type WorkspaceAdapter,
} from "@ai-code-assistant/core";

const workspace: WorkspaceAdapter = {
  kind: "example-workspace",
  async capabilities() {
    return { contractVersion: 1, read: false, write: false };
  },
};

const assistant = createAssistant({
  provider: new DeterministicFakeProvider({
    type: "success",
    chunks: ["Hello from the SDK."],
  }),
  workspace,
});

try {
  const session = await assistant.createSession({ workspaceId: "example" });
  const run = session.start({ input: "Hello" });
  const consume = (async () => {
    for await (const event of run.events) {
      // Render or route the typed event in the host.
    }
  })();
  const result = await run.result;
  await consume;
  await session.close();
} finally {
  await assistant.dispose();
}
```

## Lifecycle

- Construction validates local configuration and does not touch adapters.
- `createSession` negotiates contract capabilities and rejects a provider that
  cannot stream.
- `session.start` returns immediately; the provider begins on a microtask.
- A session accepts one active run. Overlap returns `RUN_ALREADY_ACTIVE`.
- Consume `run.events` once. Events have contiguous sequence numbers, terminal
  control events are retained, and overflowing data events produce
  `output.truncated` evidence.
- `run.result` always resolves to one terminal result for an accepted run.
  Provider and budget failures are structured results rather than thrown run
  promises.
- `run.cancel`, a supplied `AbortSignal`, session close, assistant disposal, and
  host disconnect all converge on bounded cancellation.
- Close sessions and dispose assistants. Borrowed adapters remain usable;
  adapters marked `owned` are disposed once.

## Approvals

An `approval.requested` event pauses the run. The host asynchronously calls
`run.respondToApproval(requestId, decision)`. Requests bind an immutable digest,
expire fail-closed, allow only one decision, and are revoked by cancellation.
The current foundation operations are simulated; repository writes and command
execution are not enabled.

See `examples/embedded-host` for a consumer that uses neither stdin nor stdout.

## Provider configuration

Core depends only on `ProviderAdapter`. A host chooses a wrapper and injects its
credentials. The CLI currently supports `gemini` through
`AI_CODE_ASSISTANT_PROVIDER`, reads `GEMINI_API_KEY`, and accepts a configurable
`AI_CODE_ASSISTANT_MODEL`. Future OpenAI or local wrappers implement the same
contract without changing assistant/session/run APIs.

Gemini free-tier use is restricted to synthetic, non-sensitive content because
submitted content may be used for product improvement. Use a separately
reviewed paid or local deployment before sending private repository content.

## Errors and host behavior

`SdkError` exposes a stable `code`, safe message, retryability, optional user
action, and primitive details. Credentials and vendor response objects are not
part of SDK events or errors. Authentication, rate limiting, timeout,
unavailability, malformed responses, cancellation, limits, approvals, stores,
and lifecycle misuse have distinct codes.

CLI JSON mode emits one JSON object per line with `kind` equal to `event`,
`result`, or `error`. Exit statuses are `0` success, `1` run failure, `2` usage
or configuration, `3` authentication, `4` provider failure, and `130`
interruption.
