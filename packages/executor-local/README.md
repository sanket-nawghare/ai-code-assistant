# `@ai-code-assistant/executor-local`

Linux Bubblewrap executor for approved validation commands. It fails closed
when the namespace, disposable workspace overlay, network isolation, cleared
environment, or process-tree guarantees cannot be established. There is no
unsandboxed fallback.
