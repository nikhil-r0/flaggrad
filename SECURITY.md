# Security Policy

## Reporting a Vulnerability

Please report security issues privately via GitHub Security Advisories on the repository rather than opening a public issue.

## Security Guarantees Enforced by CI Tests

- **No shell execution (`SEC-4`):** All Flagsmith (`src/flagsmith/runner.ts`), Git (`src/repo.ts`), and verification (`src/verify.ts`) subprocesses invoke `execFile` with explicit argv arrays (`shell: false`).
- **No direct network code (`SEC-6`):** `src/` contains zero imports of `fetch`, `http`, `https`, `net`, `dgram`, `undici`, or `WebSocket`; Flagsmith traffic flows exclusively through the official `flagsmith` CLI v2+.
- **Verification isolation (`VER-2`):** `plan apply --verify` strips all `FLAGSMITH_*` variables and any `*KEY*`, `*TOKEN*`, `*SECRET*`, or `*PASSWORD*` variables from child process environments.
- **Secret scrubbing (`SEC-1`, `SEC-2`, `SEC-5`):** Plans store opaque environment IDs (`environmentId`) rather than SDK keys; captured fixtures, plans, snapshots, and HTML reports are scanned for leaked credentials and scrubbed.
- **Repository containment (`SEC-3`):** File writes verify canonical realpaths and reject `..` traversal and symlink escapes before modifying any file.
