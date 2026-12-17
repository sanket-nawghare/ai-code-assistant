# Decision 0008 — Initial command isolation

- Status: Accepted for MVP
- Date: 2026-11-16
- Decision ID: D06
- Task: P00.C.2

## Context

An approved project command can execute arbitrary repository code. Approval
establishes user intent but does not isolate that code from host files,
credentials, processes, or the network. The first verified platform is Ubuntu
24.04 x86-64, so the MVP needs one enforceable Linux boundary with explicit
limitations and fail-closed capability reporting.

## Decision

Implement the initial executor with Bubblewrap (`bwrap`) using unprivileged
Linux namespaces. Sandboxed validation is the only command-execution mode in
the MVP. Do not offer an unsandboxed fallback.

The executor accepts an executable and argument array, never an implicit shell
string. The host policy must allow the executable; approval binds the exact
executable, arguments, working directory, environment key names, limits, and
sandbox capability request.

### Sandbox construction

For every execution, the adapter creates a new Bubblewrap sandbox with:

- user, mount, PID, IPC, UTS, cgroup, and network namespaces unshared;
- networking unavailable, including no inherited host network namespace;
- the canonical workspace mounted as a temporary writable overlay whose writes
  are discarded when the command exits;
- only required runtime/system directories mounted read-only;
- a fresh tmpfs `/tmp` and ephemeral empty home directory;
- a minimal `/dev` and sandbox-local `/proc`;
- the host home, credential stores, agent state, sockets, and unrelated
  filesystem paths absent;
- all capabilities dropped, nested user namespaces disabled, a new session,
  and parent-death/process-tree handling enabled; and
- a cleared environment followed by an explicit allowlist such as `PATH`,
  `HOME`, `TMPDIR`, `CI`, locale, and task-specific non-secret values.

Provider keys, cloud credentials, SSH/GPG agents, package-registry tokens,
desktop/session buses, and proxy credentials are never inherited. The working
directory must resolve inside the sandbox workspace.

The temporary overlay lets tests and builds create artifacts without modifying
the user's working tree. A command that must persist output is unsupported;
persistent repository changes use the separately reviewed workspace change-set
path.

### Process, time, and output handling

The adapter starts a dedicated process/session, captures stdout and stderr
separately, applies byte limits before emitting events, and records truncation.
Timeout or cancellation sends a graceful termination to the sandbox process
tree, waits a bounded grace period, then force-kills it. Completion is not
reported until the wrapper exits and tracked descendants are gone.

Wall-clock timeout and output-byte limits are enforced. The initial capability
report explicitly states that hard CPU, memory, disk-quota, syscall/seccomp, and
kernel-exploit isolation are not guaranteed. A request requiring one of those
guarantees is rejected as unsupported rather than executed with weaker limits.

### Capability probe and fail-closed behavior

Executor initialization verifies the supported Bubblewrap version, user
namespace availability, required namespace flags, temporary overlay support,
read-only runtime mounts, network isolation, cleared environment, and
process-tree termination using a harmless deterministic probe.

The Phase 00 host feasibility probe passed with Bubblewrap 0.11.1 and
unprivileged user namespaces enabled. It created explicit user/IPC/PID/network/
UTS/cgroup namespaces, exposed only read-only runtime paths plus a temporary
workspace overlay, confirmed provider keys were absent after `--clearenv`, wrote
inside the overlay, and confirmed the generated file did not persist on the
host. Phase 04 must turn this probe plus network/process-tree cases into the
executor contract suite; this feasibility result is not a substitute for those
tests.

If Bubblewrap is missing, prohibited by host policy, or any required probe
fails, the executor reports command execution unavailable. It must not retry
outside the sandbox, silently share the network, mount the workspace directly
writable, inherit the host environment, or invoke a shell fallback.

The Phase 05 platform suite records the Bubblewrap version and effective
capabilities. Other operating systems require a separately reviewed executor
and cannot claim command-execution support through this adapter.

## Supported guarantees

| Area | MVP guarantee |
| --- | --- |
| Host filesystem | Deny-by-default mount namespace; workspace visible through a disposable overlay; selected runtime paths read-only |
| Repository persistence | Sandbox writes discarded; only an independently approved workspace change set can persist |
| Network | Separate network namespace with no host network access |
| Environment/secrets | Environment cleared and rebuilt from an allowlist; credential values excluded |
| Processes | Separate PID namespace/session; bounded graceful then forced process-tree termination |
| Time/output | Wall-clock deadline and bounded stdout/stderr with truthful truncation receipts |
| Resource/syscall hardening | Not guaranteed in MVP; requests requiring it fail closed |

## Verification gates

- A fixture cannot read host home, `.ssh`, cloud credentials, provider keys,
  agent sockets, version-control metadata hidden by policy, or paths outside the
  sandbox mounts.
- Network connection and listener attempts cannot reach the host or internet.
- Workspace writes are visible during the command but absent afterward.
- Environment capture contains only allowlisted names/values.
- Timeout and cancellation terminate the parent and spawned descendants within
  the configured deadline and produce exactly one truthful receipt.
- Huge output is bounded and marked truncated; binary/invalid UTF-8 output does
  not corrupt the event stream.
- Every unavailable or weaker capability rejects before project code starts.

## Limitations

Bubblewrap is a low-level namespace and mount construction tool, not a complete
virtual machine or protection from kernel vulnerabilities. The initial executor
does not support network-enabled installs, GUI applications, host services,
Docker-in-Docker, persistent build artifacts, arbitrary shell pipelines, or
commands that require access outside the declared runtime/workspace mounts.

## Rejected alternatives

- Approval-only local execution was rejected because it exposes host files,
  credentials, processes, and network.
- Docker/Podman was not selected as the mandatory MVP boundary because daemon,
  image, and installation assumptions exceed the verified local workflow.
- A writable bind mount of the live workspace was rejected because validation
  could silently modify user files outside the change-set approval path.
- Silently degrading to `unshare`, chroot, or unrestricted spawn after a failed
  probe was rejected because the guarantees would differ from the capability
  report.

## Review triggers

Review when commands need network access, persistent artifacts, hard CPU/memory
or syscall limits, another operating system, a stronger VM/container boundary,
or Bubblewrap cannot support a required runtime/package layout.

## Sources checked on 2026-11-16

- [Bubblewrap project and security model](https://github.com/containers/bubblewrap)
- [Bubblewrap command reference](https://github.com/containers/bubblewrap/blob/main/bwrap.xml)
- [Linux namespace manual collection](https://www.kernel.org/pub/linux/docs/man-pages/book/man-pages-6.17.pdf)
