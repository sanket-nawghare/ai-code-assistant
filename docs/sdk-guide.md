# SDK host guide

The SDK is host-neutral: the application constructs adapters, owns user
interaction, consumes events, and decides whether any requested effect is
approved. The executable reference is `examples/embedded-host`; its tests run
as part of `npm test`.

## Construction and ownership

```ts
import { createAssistant } from "@ai-code-assistant/core";

const assistant = createAssistant({
  provider,
  workspace,
  store,      // optional; omitted means ephemeral history
  executor,   // optional; required only for approved commands
  ownership: { provider: "borrowed", workspace: "borrowed" },
});
```

Construction validates configuration synchronously but does not probe adapters,
read the filesystem, or access credentials. Borrowed adapters outlive the
assistant. Owned adapters are disposed once, in reverse dependency order.

## Session, events, approvals, and cancellation

```ts
const session = await assistant.createSession({ workspaceId });
const run = session.start({ input: "Explain the retry policy", context: {} });

const consume = (async () => {
  for await (const event of run.events) {
    render(event);
    if (event.type === "approval.requested") {
      const decision = await hostApprovalDialog(event.payload);
      await run.respondToApproval(event.payload.id, decision);
    }
  }
})();

cancelButton.onclick = () => run.cancel("cancelled by user");
const result = await run.result;
await consume;
await session.close();
await assistant.dispose();
```

Consume events concurrently with `run.result`; the stream has one consumer and
ends with exactly one terminal event matching the result. Approval is
asynchronous, bound to an immutable operation digest, expires, and never
defaults to allow. Cancellation is idempotent and bounded. Closing a session
does not replace cancelling its active run.

## Errors

Configuration mistakes throw `SdkError` during construction or method calls.
Run-time provider, policy, budget, adapter, cancellation, and approval failures
resolve as a typed `RunResult` and terminal event. Use `error.code` for control
flow and display `error.message`/`error.userAction`; do not parse messages.

## Custom adapters

Implement the public `ProviderAdapter`, `WorkspaceAdapter`, `SessionStore`, or
`ExecutorAdapter` interfaces and return truthful capabilities. Core invokes
only capabilities it negotiated. Vendor response types and credentials stay in
the provider wrapper; editor URI/document types stay in the host adapter. An
adapter must fail closed when it cannot enforce a requested bound or isolation
property.

Run the executable example with:

```sh
npm run build
node --test examples/embedded-host/test/embedded-host.test.mjs
```

It demonstrates public-package imports, construction, one session/run,
concurrent event consumption, delayed approval and denial, terminal result
matching, session close, and assistant disposal.

