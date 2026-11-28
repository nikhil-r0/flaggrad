# Contributing to FlagGrad

## Architecture & Spec Contract

1. Every requirement ID in [spec.md](./spec.md) links directly to automated Vitest assertions via `npm run status`. Changing behavior requires updating `spec.md` and matching tests in the same commit.
2. Pure-core modules (`readiness.ts`, `winner.ts`, `scanner.ts`, `codemod.ts`, `plan.ts`, `snapshot.ts`, `archive.ts`, `report.ts`, `cli.ts`, `cliSpec.ts`) must never import `fs`, `child_process`, network modules, or adapters (`ADP-7`, `SEC-6`).
3. Captured Flagsmith fixtures under `tests/fixtures/captured/` must declare `_meta.provenance: "captured"` and must be scrubbed of SDK keys, emails, and user credentials (`SEC-5`).

## Local Verification

```bash
npm install
npm run typecheck
npm test
npm run status -- --strict
```
