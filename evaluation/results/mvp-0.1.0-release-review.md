# MVP 0.1.0 release review

- Review date: 2026-11-30
- Chosen channel: private local/internal
- Published location: `.release/0.1.0` (ignored; retained in the maintainer workspace)
- Public publication: not authorized

The release command reran format, lint, architecture, type, 122 deterministic
tests, build, export/declaration inspection, and a clean six-tarball consumer
installation before producing artifacts. Every gate passed. The internal
manifest records Node v24.13.0, artifact sizes, and these SHA-256 values:

| Artifact | SHA-256 |
| --- | --- |
| cli | `a007bc5463f9e9b38f08e1cb5431ee1f3a78a5f58bb6a6f579c4b68dcc06c233` |
| core | `ee92ea079dde5a4f6c9927aabbfa5e2af25f57651d47b252afa840c101fae286` |
| executor-local | `4eba0d0ab3b9c5e50cca2ef11a55712c7082d28c548af0a26ecbc2bfb68dbda2` |
| provider-gemini | `0dfa63c012119fb001c85b37c712bd82394e654b42d6aca1b79a8beb160f8f2c` |
| storage-local | `9de350c7bb84229df0b4638ca915879d229b4e74fc14bf6bc78cbaaebcca1221` |
| workspace-local | `106c8235903ef8e7dd4e92441b632a8842f2d0d136fac05214237d475b7c6b94` |

`npm run release:internal` creates a new, empty channel directory and refuses
to overwrite prior artifacts. The generated `release-manifest.json` declares
`publicDistributionAuthorized: false`, and `SHA256SUMS` enables verification.
No registry push, Git tag, remote release, or public publication was performed.

The review accepts 0.1.0 for private/internal pilot use. A public release still
requires reviewed Apache-2.0 holder/notices and verified ownership or renaming
of the npm scope.
