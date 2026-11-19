# `@ai-code-assistant/storage-local`

Optional local append-only JSON Lines session storage. Hosts must explicitly
configure its state directory. The adapter uses restrictive directory
permissions, a single-writer lock, versioned checksummed records, credential
field redaction, reconciliation, and per-session deletion. Filesystem backups
remain outside the adapter's deletion guarantees.
