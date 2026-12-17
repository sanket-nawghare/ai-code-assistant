# Security, credentials, and data lifecycle

## Credentials and telemetry

Provider credentials are supplied by the host through environment variables or
an injected provider adapter. They are never accepted as prompts, written to
session records, included in approval digests, or inherited by validation
commands. `.env` files, private keys, and common credential files are excluded
from workspace discovery by default. Errors preserve stable codes and safe
metadata without provider response bodies or credential values.

The MVP emits no remote product telemetry. Hosts may observe the public event
stream locally, but content telemetry requires a future explicit adapter and
separate consent. The Gemini adapter sends only bounded selected context,
sets `store: false`, and reports model identity and usage in events.

## Local retention and deletion

Sessions are ephemeral unless the host explicitly configures the local store.
The local store writes checksummed JSON Lines records with restrictive
permissions under the configured directory. CLI persistence is opt-in; its
default data location is `.ai-code-assistant/sessions` inside the selected
workspace. A host can enumerate history and delete a session through the
store contract. Deletion removes that session's local record; filesystem
backups and copies remain governed by the user's backup policy.

Reloaded records contain history and recovery evidence only. They never restore
credentials, an active run, pending approval, or side-effect authority.

## Dependency and license posture

Published packages have no third-party runtime dependencies; their runtime
edges are only to other packages in this workspace. Release tooling is limited
to TypeScript (Apache-2.0), Biome (MIT or Apache-2.0), Node type declarations
(MIT), and pnpm. The package-manager production license report is empty because
there are no external production dependencies.

The architecture decision selects Apache-2.0, but repository ownership and the
final copyright notice have not received legal review. Consequently the 0.1.0
artifact channel is private/internal only. External registry or public source
distribution is prohibited until a reviewed root license and notices are
committed.

