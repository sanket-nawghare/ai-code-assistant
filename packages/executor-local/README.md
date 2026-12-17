# `@ai-code-assistant/executor-local`

Linux Bubblewrap executor for approved validation commands. It fails closed
when the namespace, disposable workspace overlay, network isolation, cleared
environment, or process-tree guarantees cannot be established. There is no
unsandboxed fallback.

Each execution uses new user, mount, PID, IPC, UTS, cgroup, and network
namespaces; drops capabilities; disables nested user namespaces; mounts system
and selected runtime paths read-only; exposes the repository through a
disposable overlay; and provides fresh `/tmp`, `/proc`, `/dev`, and an empty
home. The environment is cleared and rebuilt from `PATH`, `HOME`, `TMPDIR`,
`CI`, locale defaults, and the reviewed non-secret overlay. Provider, cloud,
proxy, SSH/GPG, registry, and desktop-session credentials are not inherited.

The adapter enforces wall-clock and combined output limits and terminates the
detached Bubblewrap process group on timeout, cancellation, or disposal.
Sandbox and unexpected host workspace changes are reported but never reverted
automatically. A restrictive execution journal reports interrupted work as
uncertain after restart and never replays it.

The MVP does not promise hard CPU/memory/disk quotas, seccomp filtering, kernel
exploit protection, network-enabled installs, persistent build artifacts, GUI
access, or commands outside the configured executable allowlist. Requests for
unsupported hardening fail before project code starts.
