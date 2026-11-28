# FlagGrad Test Harness & Edge-Case Matrix

This document details FlagGrad's four-layer test infrastructure, how every requirement ID in [spec.md](../spec.md) maps to automated tests, and the high-risk domain edge cases enforced before any code ships.

---

## 1. Architecture of the Four-Layer Test Harness

| Layer | Config / Command | Speed | External Deps | Purpose |
|---|---|---|---|---|
| **1. Fast Pure-Core + Guardrails** | `npm test` (`vitest.config.ts`) | `< 2s` (once implemented) | None | Readiness invariants, AST scanner, golden/differential `vm` codemod, normalizers on captured fixtures, static import/security guardrails |
| **2. Ephemeral Real-Git Repo** | `npm test` (`tests/helpers/tempRepo.ts`) | `< 2s` | `git` binary | Real `git init` repos in `os.tmpdir()` for `GitRepo`, dirty tree, moved HEAD, `--ref` isolation, atomic rollback, and `../` traversal refusal |
| **3. Replayable CLI & Demo Flows** | `npm test` (`tests/helpers/fakeFlagsmithCli.ts`) | `< 1s` | None | Injects `FakeFlagsmithCli` (backed by `tests/fixtures/captured/*.json`) into `runCliCommand` to verify exit codes, token budgets, secret redaction, `DEM-1`–`DEM-3`, and call counts |
| **4. Live Self-Hosted E2E + Status** | `npm run test:e2e` (`vitest.e2e.config.ts`) + `npm run status` | `~5–10s` | Docker Flagsmith + `flagsmith` CLI v2+ | Live verification against `http://localhost:8000` (`E2E-1`–`E2E-4`), provenance gate (`FLAGGRAD_REQUIRE_CAPTURED=1`), and `spec.md` requirement tracker |

---

## 2. File Inventory

### Configuration & Scripts
- [vitest.config.ts](../vitest.config.ts) — Unit/integration suite (`tests/**/*.test.ts`, excluding `tests/e2e/**`).
- [vitest.e2e.config.ts](../vitest.e2e.config.ts) — Isolated live E2E suite (`tests/e2e/**/*.e2e.test.ts`).
- [scripts/status.ts](../scripts/status.ts) — Parses all `**REQ-ID** [P0|P1]` lines from [spec.md](../spec.md), runs Vitest's `--reporter=json` (plus `--e2e` when enabled), and reports `PASS / FAIL / BACKLOG` for every requirement (`--strict` exits non-zero if any P0 is not `PASS`).
- [scripts/seed-flagsmith.mjs](../scripts/seed-flagsmith.mjs) — Idempotent one-command seed script (`npm run seed:demo`) for self-hosted Flagsmith Docker (`v2.295.2`). Automates environment creation, `mv-options` `key` patching, `flagsmith_database` `WarehouseConnection` setup, `version: 1` metric creation, 200 synthetic exposure/conversion events, and experiment completion.

### Helpers & Fixtures
- [tests/helpers/tempRepo.ts](../tests/helpers/tempRepo.ts) — Creates ephemeral real Git repositories in `os.tmpdir()`, tracks commits, simulates dirty trees/uncommitted edits, and cleans up in `afterEach`.
- [tests/helpers/fakeFlagsmithCli.ts](../tests/helpers/fakeFlagsmithCli.ts) — Replayable `FlagsmithClient` fake seeded from `tests/fixtures/captured/*.json` with scenario overrides and separate `readCalls` / `mutatingCalls` logs.
- [tests/helpers/codemodRunner.ts](../tests/helpers/codemodRunner.ts) — Runs every golden fixture through three checks: (1) exact output + `ts.createSourceFile` syntax check (`CMD-7`), (2) idempotency `apply(apply(x)) === apply(x)` (`CMD-8`), and (3) Node `vm` differential execution (`CMD-9`) comparing original vs. transformed behavior with a stubbed Flagsmith client serving `winner`.
- [tests/helpers/evidenceFactory.ts](../tests/helpers/evidenceFactory.ts) — Builds valid `ReadinessInput` test objects and provides `deepFreeze()` for `RDY-20`.
- [tests/fixtures/codemod/cases.ts](../tests/fixtures/codemod/cases.ts) — Golden input/expected cases covering `CMD-1`–`CMD-14`.
- `tests/fixtures/captured/*.json` — 12 real JSON payloads captured from live Flagsmith `v2.295.2` via `flagsmith` CLI `v2.0.0`, all tagged `_meta.provenance: "captured"`.

### Test Suites & Spec Mapping
| Test File | Requirements Covered | Key Edge Cases Verified |
|---|---|---|
| [tests/readiness.test.ts](../tests/readiness.test.ts) | `RDY-1`–`RDY-21` (`RDY-6` `[P1]` `todo`) | `--environments` filtering, missing env `ENVIRONMENT_NOT_FOUND`, `srm_p_value: null` (`SRM_UNKNOWN`) vs `< 0.001` (`SRM_FAILED`), `NO_APPLICABLE_CODEMOD`, repo-wide dynamic calls in `notes` only, `fast-check` fail-closed (`RDY-18`) & monotonicity (`RDY-19`), `deepFreeze` immutability (`RDY-20`), no `"safe to delete/remove"` (`RDY-21`) |
| [tests/scanner.test.ts](../tests/scanner.test.ts) | `SCN-1`–`SCN-14` (`SCN-13`, `SCN-14` `[P1]` `todo`) | Exact key matching, `repository`-scoped `unresolved_dynamic_flag_access` vs `flag`-scoped `dynamic_key`, `useFlags` (`react_hook`), `testRefs` separation, `node_modules`/`dist`/`.git` skip, CRLF + Unicode line numbers, `unparseable_file` |
| [tests/codemod.test.ts](../tests/codemod.test.ts) | `CMD-1`–`CMD-14` | Lexical-scope `{ ... }` preservation (`const x` collision test in `vm`), `else if` chains, JSX expression container unwrapping, CRLF preservation, multiple occurrences + untouched sibling flags, `winner_kind_mismatch` skip |
| [tests/plan-and-repo.test.ts](../tests/plan-and-repo.test.ts) | `PLN-1`–`PLN-10`, `SEC-3` | Instance/project binding in `planHash` & `evidenceHash`, `fetchedAt` invariance, `PLAN_TAMPERED`, `APPROVAL_MISSING`/`APPROVAL_MISMATCH`, `FLAGSMITH_DRIFT`, `REPO_DIRTY`/`REPO_COMMIT_CHANGED`, `NOT_READY`, multi-file write rollback (`PLN-9`), zero Flagsmith mutations (`PLN-10`), `../` traversal (`SEC-3`) |
| [tests/archive.test.ts](../tests/archive.test.ts) | `ARC-1`–`ARC-9` | `--confirm-deployed` requirement, test refs still blocking (`ARC-2`), text mentions warning only (`ARC-3`), fresh metadata refetch refusing `PROTECTED_FLAG`/`ALREADY_ARCHIVED`, `--ref` ignoring uncommitted working-tree edits (`ARC-7`), exact mutating call count `0` vs `1` (`ARC-9`) |
| [tests/flagsmith-adapter.test.ts](../tests/flagsmith-adapter.test.ts) | `ADP-1`–`ADP-6`, `SEC-1`, `SEC-2` | Host-scoped `FLAGSMITH_API_KEY_localhost_8000` resolution, CLI arg/path injection rejection, `CLI_TOO_OLD` (`< 2.0`), typed error mapping, normalizers against all real captured fixtures, `enabled: false` vs stale variant weights, `FLAGSMITH_API_KEY_*` redaction |
| [tests/cli-and-demos.test.ts](../tests/cli-and-demos.test.ts) | `CLI-1`–`CLI-7`, `TOK-1`, `TOK-2`, `DEM-1`–`DEM-3` | `DEM-1` (Dev vs Prod `ENV_DISAGREEMENT`), `DEM-2` (`PROTECTED_FLAG`), `DEM-3` (happy path `--ack SRM_UNKNOWN,ENV_DISAGREEMENT` → `plan apply` → `commit` → `archive`), exit codes (`0`, `2`, `10`, `11`, `12`, `13`, `14`, `20`), `<= 3000`/`<= 1500` char budgets, `--include-diff` omission |
| [tests/static-guardrails.test.ts](../tests/static-guardrails.test.ts) | `ADP-7`, `SEC-4`, `FIX-1`, `FIX-2` | Pure-core import isolation check, `exec(`/`shell: true`/`eval` ban, `child_process` restricted to `runner.ts` and `repo.ts`, `_meta.provenance` + `FLAGGRAD_REQUIRE_CAPTURED=1` gate |
| [tests/skill-and-traceability.test.ts](../tests/skill-and-traceability.test.ts) | `SKL-1`–`SKL-6`, `TRC-1` | Skill frontmatter, CLI parser validation on every `flaggrad` code block, Checkpoint 1/2 ordering, `<= 300` lines / `<= 2500` tokens, no direct `flagsmith feature update`, `--json` everywhere, and 100% `spec.md` → test ID coverage (`TRC-1`) |
| [tests/e2e/flagsmith.e2e.test.ts](../tests/e2e/flagsmith.e2e.test.ts) | `E2E-1`–`E2E-4` | Official `flagsmith` v2+ CLI capabilities, complete captured evidence bundle check, live `experiment inspect`, and live `graduate --dry-run` reaching non-`BLOCKED` |

---

## 3. Initial Red-Green Baseline (Pre-Implementation)

With typed stubs in `src/` and the full harness wired:
- `npm run typecheck` (`tsc --noEmit`): **PASS** (0 errors)
- Passing immediately (infrastructure, skill structure, static guardrails, fixture provenance, and `TRC-1` traceability once CLI IDs are expanded): `ADP-4`, `ADP-6`, `ADP-7`, `SEC-4`, `SKL-1`, `SKL-3`, `SKL-4`, `SKL-5`, `SKL-6`, `FIX-1`, `FIX-2`, `TRC-1`.
- Remaining `P0` behaviors fail cleanly with `Not implemented: ...` (ready for tight red-green implementation module by module).
- `P1` items (`RDY-6`, `SCN-13`, `SCN-14`) sit cleanly in `BACKLOG` (`it.todo`).

---

## 4. Recommended Red-Green Implementation Order

1. **Adapters & Security (`ADP-*`, `SEC-1..3`, `E2E-*`):** Implement `src/flagsmith/runner.ts`, `src/flagsmith/normalizers.ts`, `src/flagsmith/cli.ts`, and `src/repo.ts`. Verify `tests/flagsmith-adapter.test.ts`, `SEC-3`, `PLN-9`, and `E2E-1..E2E-3` go green.
2. **Pure Core (`RDY-*`, `SCN-*`, `CMD-*`):** Implement `src/readiness.ts`, `src/scanner.ts`, and `src/codemod.ts`. Verify all unit, property (`fast-check`), golden, and `vm` differential suites go green.
3. **Plan, Archive & CLI (`PLN-*`, `ARC-*`, `CLI-*`, `TOK-*`, `DEM-*`, `SKL-2`):** Implement `src/plan.ts`, `src/archive.ts`, `src/cliSpec.ts`, `src/commands.ts`, and `src/cli.ts`.
4. **Full Release Gate:** Run `FLAGGRAD_REQUIRE_CAPTURED=1 npm run gate` and `npm run status -- --e2e --strict`.
