# FlagGrad

> **Every experiment deserves a safe ending.**

**[▶ Watch the 3-minute demo on YouTube](https://youtu.be/gyudXTrA9n4?si=adojJPHVuUvFBIsJ)**

FlagGrad is a **deterministic experiment graduation engine for Flagsmith**. Once your team selects a winning variation, FlagGrad verifies the statistical evidence, scans your codebase with a TypeScript/JavaScript AST engine, generates a signed, time-bounded migration plan, applies it atomically with automatic rollback if tests fail, and archives the flag in Flagsmith only after you confirm production deployment.

**What FlagGrad is not:** a winner-picker, a "flag cleaner", or an AI code-rewriter. It never touches code the LLM hasn't seen; every edit is a compiler-AST range replacement, byte-identical outside the changed slice, and idempotent.

---

## Why FlagGrad Exists

Stale-flag scanners and "AI removes a flag" scripts already exist. FlagGrad owns the step that nothing else does — the gap between *experiment finished* and *flag gone*:

| Pain Point | FlagGrad's Answer |
|---|---|
| **Sample Ratio Mismatch goes unnoticed** | Reads live Flagsmith SRM p-value; blocks graduation if p < 0.001; captures a hash-bound SRM snapshot before post-completion rollout resets `srm_p_value` to `null` |
| **Staging ≠ Production drift is missed** | Per-environment state check via `flagsmith flag get -e <sdk_key>`; flags `ENV_DISAGREEMENT` and forces explicit acknowledgement |
| **Variation `key` ≠ served `value` silently picks the wrong branch** | `winner.ts` maps `key → value` explicitly; `variant_ternary` compares code literals against the runtime-served value, not the variation key |
| **No auditable record of why a flag was removed** | Signed, hash-bound graduation plan records experiment ID, evidence, acknowledgements, unverified assumptions, and the approval token |
| **Tests break after migration and there is no rollback** | `plan apply --verify "npm test"` applies changes, runs your tests, and byte-for-byte restores every file on failure (exit 15) |
| **Flag archived before code is deployed** | `archive` requires `--confirm-deployed` and verifies zero references at the committed `--ref` before making the one mutating Flagsmith API call |

---

## Tracks

| Track | Description | FlagGrad's Coverage |
|---|---|---|
| **Track 3** *(primary)* | **Build on Open Source Flagsmith** | Self-hosted Flagsmith `v2.295.2` via Docker Compose; integration built entirely around the official `flagsmith` CLI `v2.0.0`; full captured API fixture bundle in `tests/fixtures/captured/` |
| **Track 4** *(primary)* | **Flagsmith Agent Skills** | `skills/flaggrad-graduate/SKILL.md` — 62 lines / ~770 tokens; guides an agent from `doctor` to `archive` with two mandatory human checkpoints |
| **Track 2** *(bonus)* | **AI Agents & Feature Flags** | Agent uses only `flaggrad --json` calls — zero production files read or edited by the LLM; in the controlled benchmark (`checkout_bench_exp`), measured −34.0% output tokens and −39.9% context window vs. a raw-CLI baseline agent |

---

## Tested Versions

| Component | Tested Version | Notes |
|---|---|---|
| Self-hosted Flagsmith | `2.295.2` | Pinned in [`docker-compose.yml`](./docker-compose.yml) |
| Official `flagsmith` CLI | `2.0.0` | Host-scoped auth (`FLAGSMITH_API_KEY_<host>_<port>`) |
| Node.js | `>= 20` (`24.x` tested) | Zero direct network imports in `src/` |

---

## Architecture

```text
  flaggrad CLI (src/bin.ts)
         │
         ▼
  ┌─────────────────────────────────────────────────────────────────────┐
  │ Pure Core (no fs, child_process, network, or adapters)              │
  │                                                                     │
  │  winner.ts ──► scanner.ts ──► codemod.ts ──► readiness.ts ──► plan.ts │
  │  snapshot.ts ──► report.ts ──► archive.ts ──► cli.ts / cliSpec.ts   │
  └──────────────────────────▲──────────────────────────────────────────┘
                             │ typed boundary (normalized models)
         ┌───────────────────┼───────────────────────┐
         ▼                   ▼                       ▼
  FlagsmithCli         GitRepo (src/repo.ts)   VerifyRunner (src/verify.ts)
  (official CLI v2+)   mode-preserving         no-shell execFile, stripped
                       rollback & symlink      FLAGSMITH_*/secret env vars
                       containment
```

The core (`winner`, `scanner`, `codemod`, `readiness`, `plan`, `snapshot`, `report`, `archive`) does **zero IO**. Every Flagsmith call goes through `src/flagsmith/runner.ts`; every git/filesystem operation goes through `src/repo.ts`.

---

## Setup

### Prerequisites

- **Docker** (for self-hosted Flagsmith) and **Docker Compose**
- **Node.js >= 20** (`24.x` recommended)
- **Official Flagsmith CLI v2+** — install once:
  ```bash
  pip install flagsmith-cli   # or: brew install flagsmith
  flagsmith --version         # must be 2.x
  ```

### 1. Start Flagsmith, build, and seed

```bash
# Start pinned Flagsmith v2.295.2
docker compose up -d

# Install dependencies and compile TypeScript
npm install
npm run build

# Seed demo org, project, environments, and experiments (idempotent)
npm run seed:demo
```

The seed script prints shell exports — copy and run them:

```bash
export FLAGSMITH_API_URL=http://localhost:8000
export FLAGSMITH_API_KEY_localhost_8000="<printed-master-api-key>"
export FLAGSMITH_ORGANISATION="<org-id>"
export FLAGSMITH_PROJECT="<project-id>"
export FLAGSMITH_ENVIRONMENT="<prod-env-key>"
export FLAGGRAD_DEV_ENV="<dev-env-key>"
export FLAGGRAD_E2E_EXPERIMENT_ID="<experiment-id>"
```

> **Why host-scoped credentials?** The official Flagsmith CLI v2.0.0 requires `FLAGSMITH_API_KEY_<host>_<port>` for non-`api.flagsmith.com` URLs — `FLAGSMITH_API_KEY` is silently ignored. FlagGrad's `doctor` command checks this for you.

### 2. Verify the setup

```bash
flaggrad doctor --json
```

Doctor checks (and exits 16 on failure): CLI version ≥ 2, host-scoped credential present and set, API reachable, project/environment access, git available, Node version. It also reports whether the Flagsmith Experimentation warehouse connection is configured.

### 3. (Optional) Make `flaggrad` globally available

```bash
npm link
# or: ln -sf "$(pwd)/dist/bin.js" ~/.local/bin/flaggrad
```

### 4. Run the full self-check

```bash
npm run verify:quickstart
```

This validates a clean-checkout build, smoke-tests all demo scenarios, and exits 0 if everything is healthy.

---

## Walkthrough: Graduating an Experiment

### Step 1 — Inspect the experiment

```bash
flaggrad experiment inspect "$FLAGGRAD_E2E_EXPERIMENT_ID" \
  --environment "$FLAGSMITH_ENVIRONMENT" --json
```

Returns experiment status, SRM p-value, sample sufficiency, variant list, and rollout decision — all in a compact JSON envelope ≤ 1,500 characters.

### Step 2 — (Optional) Capture SRM snapshot before completion

Flagsmith `v2.295.2` resets `srm_p_value` to `null` after the completion rollout sets the environment default to 100% winner. Capture a hash-bound SRM snapshot _before_ completion to lift the `SRM_UNKNOWN` review gate later:

```bash
flaggrad experiment snapshot "$FLAGGRAD_E2E_EXPERIMENT_ID" \
  --environment "$FLAGSMITH_ENVIRONMENT" --json
```

The snapshot is stored at `.flaggrad/evidence/<experimentId>.json`, is read-only against Flagsmith, and contains no credentials.

### Step 3 — Check the graduation backlog

```bash
flaggrad candidates --environment "$FLAGSMITH_ENVIRONMENT" --json
```

Lists completed experiments alongside their codebase reference counts and status classification (`ready_to_graduate`, `graduated_pending_archive`, `archived_but_referenced`, etc.) — hazards first.

### Step 4 — Dry-run graduation (see what would change)

```bash
flaggrad graduate checkout_v3 \
  --experiment "$FLAGGRAD_E2E_EXPERIMENT_ID" \
  --environment "$FLAGSMITH_ENVIRONMENT" \
  --environments "$FLAGSMITH_ENVIRONMENT,$FLAGGRAD_DEV_ENV" \
  --winner rollout \
  --dry-run --json
```

`--winner rollout` uses the rollout variant Flagsmith recorded at experiment completion. The dry-run returns the readiness decision (`BLOCKED`, `NEEDS_REVIEW`, `READY_AFTER_MANUAL_REVIEW`, or `READY_FOR_CODEMOD`) with every reason code, notes, and AST scan results — without writing any files.

**Common outcomes:**

| Exit | Decision | Meaning |
|---:|---|---|
| `10` | `BLOCKED` | Cannot proceed — e.g. `SRM_FAILED`, `PROTECTED_FLAG`, `SAMPLE_INSUFFICIENT` |
| `11` | `NEEDS_REVIEW` | Reviewable warnings — e.g. `ENV_DISAGREEMENT`, `SRM_UNKNOWN`, `RESULTS_NOT_FINAL` |
| `0` | `READY_FOR_CODEMOD` | All checks passed |

### Step 5 — Write a signed graduation plan

Acknowledge review-only warnings with `--ack <CODE,CODE>` and write the signed plan:

```bash
flaggrad graduate checkout_v3 \
  --experiment "$FLAGGRAD_E2E_EXPERIMENT_ID" \
  --environment "$FLAGSMITH_ENVIRONMENT" \
  --environments "$FLAGSMITH_ENVIRONMENT,$FLAGGRAD_DEV_ENV" \
  --winner B \
  --ack ENV_DISAGREEMENT,RESULTS_NOT_FINAL \
  --out graduation-plan.json --json
```

The plan (`graduation-plan.json`) contains the approval token (first 12 hex chars of `planHash`), expiry timestamp (default 24 h), instance binding, winner (both variation `key` and runtime-served `value`), evidence hash, affected files, and acknowledged assumptions. It stores the non-secret `environmentId` — never an SDK key.

### Step 6 — (Optional) Generate an offline HTML review report

```bash
flaggrad plan report graduation-plan.json --html graduation-report.html --json
```

A self-contained, single-file HTML document with zero external requests. All dynamic values (including source code in diffs) are HTML-escaped. Opens in any browser for human review before applying.

### Step 7 — Apply the plan and verify with your tests

```bash
flaggrad plan apply graduation-plan.json \
  --approve "<12-char-token>" \
  --verify "npm test" --json
```

Apply protocol:
1. Preflight: plan hash intact, token matches, not expired, decision `READY_*`, re-fetched Flagsmith evidence matches `evidenceHash`, HEAD and file content unchanged.
2. Stage and atomically rename every file (any write failure restores all).
3. Run `--verify` via `execFile` (no shell, `cwd = repo root`, sanitized env — `FLAGSMITH_*` and `*KEY|*TOKEN|*SECRET|*PASSWORD*` vars are stripped).
4. **On non-zero verify exit or timeout:** byte-for-byte restore every modified file, exit 15.
5. Never calls a mutating Flagsmith endpoint.

### Step 8 — Commit, deploy, verify zero references, and archive

```bash
# After committing and deploying:

# Confirm zero references at the committed ref (dry-run)
flaggrad archive checkout_v3 --ref main --dry-run --json

# Archive after explicit deployment confirmation
flaggrad archive checkout_v3 --ref main --confirm-deployed --json
```

Archive checks (in order): not protected, not already archived, zero code/test references at `--ref` (reads committed tree, not working directory), explicit `--confirm-deployed`. On success: exactly one mutating Flagsmith API call. On refusal or `--dry-run`: zero mutating calls.

> **Archive ≠ Delete.** Following Flagsmith's safety lifecycle, `flaggrad archive` only archives the feature — a reversible metadata operation. Permanent deletion remains a manual follow-up decision in the Flagsmith UI.

---

## How FlagGrad Uses Flagsmith

FlagGrad integrates with Flagsmith exclusively through the **official `flagsmith` CLI v2+** as its sole Flagsmith process gateway — `src/` contains zero `fetch`, `http`, or `https` imports (enforced by `SEC-6`). (Only the Docker setup helper `scripts/seed-flagsmith.mjs` calls the REST API directly to seed Flagsmith.) Here is every Flagsmith CLI/API surface FlagGrad uses:

| Purpose | Flagsmith API / CLI Call |
|---|---|
| **Feature metadata** (tags, `is_archived`, override counts) | `flagsmith api api/v1/projects/<id>/features/<fid>/` + `tags/` (supplements `feature get` which strips `tags`) |
| **Per-environment flag state** (served value, variant weights, overrides) | `flagsmith flag get <feature> -e <sdk_key> --json` |
| **Experiment metadata & rollout decision** | `flagsmith api api/v1/environments/<env_key>/experiments/<id>/` |
| **Experiment results** (SRM p-value, Bayesian lift, exposures, `is_final`) | `flagsmith api .../experiments/<id>/results/` |
| **Experiment list** (graduation backlog) | `flagsmith api api/v1/environments/<env_key>/experiments/` |
| **Feature dependents** | `flagsmith api .../features/<fid>/dependents/` |
| **Feature Health events** | `flagsmith api api/v1/projects/<id>/feature-health/events/` |
| **Warehouse connection** (doctor check) | `flagsmith api api/v1/environments/<env_key>/warehouse-connections/` |
| **Archive** (the one mutating call) | `flagsmith feature update <feature> --archive` |

### Real Flagsmith `v2.295.2` Quirks Handled

Building and testing against live self-hosted Flagsmith `v2.295.2` uncovered four behaviors that would silently break a naive integration (verified in [`tests/fixtures/captured/`](./tests/fixtures/captured)):

1. **Host-scoped CLI credentials:** `flagsmith` CLI `v2.0.0` requires `FLAGSMITH_API_KEY_<host_underscored>_<port>` (e.g., `FLAGSMITH_API_KEY_localhost_8000`) for custom API URLs; `FLAGSMITH_API_KEY` is silently ignored. `flaggrad doctor` verifies the correct variable is set.

2. **`flagsmith feature get` strips `tags` and `is_archived`:** The CLI's `feature get` output omits `tags`, `is_archived`, and override counts. FlagGrad supplements via `flagsmith api api/v1/projects/<id>/features/<fid>/` and `.../tags/` — still through the official CLI subprocess, not raw HTTP — and fails closed as `PROTECTED_FLAG` if tag metadata is unresolvable, though `feature get` should return these fields so this extra round-trip isn't needed.

3. **Post-rollout `srm_p_value: null` after `is_final: true`:** When Flagsmith `2.295.2` rolls out 100% to the winner at experiment completion, it sets the environment default and recomputes expected shares — `control` now has 0% expected share, causing the SRM calculator to emit `null`. This happens even after `results/refresh/` sets `is_final: true`. `flaggrad experiment snapshot` captures the SRM p-value before completion so later graduation needs no `SRM_UNKNOWN` waiver.

4. **Variation `key` vs. runtime-served `value`:** Flagsmith multivariate options store a variation `key` (e.g., `"variant_express"`) and a separate runtime-served value (e.g., `"Express CTA"`). `src/winner.ts` maps `key → value` explicitly, and `variant_ternary` compares code literals against `value` — not `key` — so it never picks the wrong branch.

---

## Supported Patterns & Explicit Limitations

FlagGrad uses the TypeScript compiler AST (`typescript` package) for **TypeScript/JavaScript only** (`.ts`, `.tsx`, `.js`, `.jsx`, `.mjs`, `.cjs`). Text outside edited ranges is byte-identical; edits are idempotent (`apply(apply(src)) === apply(src)`).

| Pattern | What Gets Transformed | Left Untouched (`uncertain` / non-goal) |
|---|---|---|
| `boolean_if` | `if (client.hasFeature("flag")) { ... } [else ...]` and `isFeatureEnabled` variants | Negated (`!hasFeature`), compound (`&&`/`\|\|`), bare assignments, early-return-without-else, aliased/dynamic keys |
| `boolean_ternary` | `client.hasFeature("flag") ? A : B` and `flag?.enabled ? A : B`, incl. JSX container unwrapping | Dynamic keys, custom methods not in options, compound conditions |
| `variant_ternary` | `client.getValue("flag") === "winnerValue" ? A : B` (strict `===`/`!==` only); also `getExperimentFlag("flag")?.value === "lit"`, `useExperiment("flag")?.value`, bound `const flag = ...` | Loose `==`/`!=`, `switch`, literal matching no known variation value, nested dispatch |
| `experiment_sdk` | `getExperimentFlag("flag")`, React `useExperiment("flag")` (inline `?.value`, `?.variant`, `?.enabled`); single-scope `const flag = ...` bindings when all usages are handled; `trackExposureEvent("flag", ...)` statements removed | `let` reassignments, non-statement `trackExposureEvent`, unhandled binding properties |
| Lexical scope | Preserves `{ ... }` block when `const`, `let`, `class`, or `function` declarations exist inside the kept branch | Cross-file macro expansion, `eval` patterns |
| Parse safety | Syntax errors emit `unparseable_file` instead of guessing partial AST edits | — |
| Test files | References in `*.test.*`, `*.spec.*`, `tests/`, `__tests__/` recorded under `affectedTests` | Test code is **never** auto-mutated |
| Other languages | Python, Java, Go, Ruby, Dart, etc. | **Out of scope** — left untouched |

---

## Readiness Decisions

FlagGrad **fails closed**: whenever statistical evidence is missing, corrupted, or ambiguous (`SRM_FAILED`, `SAMPLE_INSUFFICIENT`, `PROTECTED_FLAG`, or `is_final: false`), it refuses to graduate with a typed exit code (`10` for hard blocks, `11` for review-gated warnings) rather than guessing.

| Decision | Meaning |
|---|---|
| `BLOCKED` (exit 10) | ≥ 1 block reason. No plan produced. Cannot be acknowledged. |
| `NEEDS_REVIEW` (exit 11) | Review reasons present and unacknowledged. Plan exists for reading; cannot be applied. |
| `READY_AFTER_MANUAL_REVIEW` (exit 0) | All review reasons explicitly acknowledged with `--ack CODE`. Plan can be applied. |
| `READY_FOR_CODEMOD` (exit 0) | Zero reasons. All machine-verifiable checks passed. |

Block reasons include: `EXPERIMENT_RUNNING`, `SRM_FAILED` (p < 0.001), `SAMPLE_INSUFFICIENT`, `PROTECTED_FLAG`, `WINNER_MISSING`, `ALREADY_ARCHIVED`, `NO_CODE_REFERENCES`, `NO_APPLICABLE_CODEMOD`.

Review reasons (acknowledgeable with `--ack`): `RESULTS_NOT_FINAL`, `SRM_UNKNOWN`, `ENV_DISAGREEMENT`, `WINNER_DIFFERS_FROM_ROLLOUT`, `UNCERTAIN_REFERENCES`, `SEGMENT_OVERRIDES_PRESENT`, `DEPENDENTS_PRESENT`.

---

## Track 4 — Agent Skill

[`skills/flaggrad-graduate/SKILL.md`](./skills/flaggrad-graduate/SKILL.md) is a 62-line, ~770-token agent skill with two mandatory human-in-the-loop checkpoints:

- **Checkpoint 1:** Agent pauses after `graduate --out graduation-plan.json` and requires explicit user approval (and the approval token) before running `plan apply`.
- **Checkpoint 2:** Agent pauses after apply + commit and waits for the user to confirm production deployment before running `archive --confirm-deployed`.

The skill's first command is always `flaggrad doctor --json` — it stops immediately on any failing check.

### Live Execution Measurements

Recorded against self-hosted Flagsmith `v2.295.2`, experiment `4` (`checkout_skill_1795861932264`, winner `express`) in [`docs/live-skill-run.md`](./docs/live-skill-run.md):

| Artifact / Command | Compact JSON | Est. Tokens | Budget |
|---|---:|---:|---|
| `SKILL.md` (v2.0) | 3,078 chars / 62 lines | 770 | ≤ 300 lines / ≤ 2,500 tokens |
| `experiment inspect --json` | 411 chars | 103 | ≤ 1,500 chars |
| `graduate --dry-run --json` | 722 chars | 181 | ≤ 3,000 chars |
| `graduate --out --json` | 763 chars | 191 | ≤ 3,000 chars |
| `plan apply --json` | 250 chars | 63 | — |
| `archive --dry-run --json` | 563 chars | 141 | — |
| `archive --confirm-deployed --json` | 332 chars | 83 | — |
| **All 6 steps combined** | **3,041 chars** | **762** | — |

**Full demo run session** (`checkout_skill_1795861932264`, 32 turns, model `gemini-4-hydrogen-high`): 89,311 uncached input tokens + 501,435 cache-read tokens + 10,205 output tokens. Final context window: **29,498 tokens** (**−31.6%** vs. the 43,095-token baseline run).

### Head-to-Head Benchmark: With vs. Without FlagGrad

Controlled comparison on experiment `7` (`checkout_bench_exp`), identical model (`gemini-4-hydrogen-high`), compared against the baseline agent run (`43,095` final context tokens):

| Metric | Baseline (Agent + `flagsmith` CLI) | FlagGrad (Agent + `SKILL.md`) | Delta |
|---|---:|---:|---|
| **Output Tokens Generated** | 12,400 | 8,180 | **−34.0%** |
| **Final Context Window** | 43,095 tokens | 25,920 tokens | **−39.9%** |
| **Cache-Read Input Tokens** | 619,564 | 398,766 | **−35.6%** |
| **Production Files Read by LLM** | 5 files | **0 files** | **−100%** |
| **Production Files Edited by LLM** | 1 file (1,240 tokens) | **0 files** | **−100%** |
| **Raw Flagsmith CLI / API Queries** | 11 trial-and-error | **0 raw calls** | 14 structured `flaggrad` calls |
| **AST Codemod Fidelity** | LLM-generated rewrite | Deterministic compiler AST | **100% byte-for-byte** |

Reproduce locally:
```bash
npm run bench
```

---

## CLI Reference

```text
flaggrad doctor [--environment <key>] [--repo <path>] [--json]
flaggrad experiment inspect  <experimentId> --environment <key> [--json]
flaggrad experiment snapshot <experimentId> --environment <key> [--out <file>] [--json]
flaggrad candidates --environment <key> [--all] [--repo <path>] [--json]
flaggrad graduate <flag> --experiment <id> --environment <key> --winner <on|off|control|rollout|VARIATION_KEY>
                  [--environments a,b] [--ack CODE,CODE] [--snapshot <file>] [--out plan.json]
                  [--ttl <hours>] [--dry-run] [--include-diff] [--repo <path>] [--json]
flaggrad plan apply  <plan.json> --approve <token> [--verify "<cmd>"] [--verify-timeout <s>] [--repo <path>] [--json]
flaggrad plan report <plan.json> --html <out.html> [--repo <path>] [--json]
flaggrad archive <flag> --ref <ref> [--confirm-deployed] [--dry-run] [--repo <path>] [--json]
```

**Exit codes:** `0` ok · `2` usage · `10` BLOCKED · `11` NEEDS_REVIEW/NOT_READY · `12` plan expired · `13` archive refused · `14` approval invalid · `15` verify failed (files restored) · `16` doctor failed · `20` Flagsmith error

---

## Verification & Requirement Contract

Every requirement ID in [`spec.md`](./spec.md) maps to a Vitest test via [`scripts/status.ts`](./scripts/status.ts). All 141 `[P0]` requirements pass:

```bash
npm run build

# Full gate (typecheck + unit/integration + e2e + status)
# With Flagsmith running on :8000 and seed env exports sourced:
FLAGGRAD_REQUIRE_CAPTURED=1 npm run gate

# Check requirement pass/fail/backlog
npm run status -- --e2e --strict
```

Gate results: **141/141 P0 PASS, 0 FAIL, 25 BACKLOG** (Ring 3 `[P1]` stretch items, tracked as `it.todo`). Full results in [`docs/verification-and-live-run.md`](./docs/verification-and-live-run.md).

---

## Security Guarantees

- **No secrets in output:** `FLAGSMITH_*`, `*KEY*`, `*TOKEN*`, `*SECRET*`, `*PASSWORD*` env vars are never logged, never passed to `--verify` commands, and never stored in plan files or snapshots.
- **Plans store `environmentId`, never `environmentKey`:** Non-secret identifier only.
- **No shell execution:** `src/` uses `execFile` exclusively (via `runner.ts`, `repo.ts`, `verify.ts`). No `eval`, no `exec`, no shell metacharacters.
- **No network code in `src/`:** Zero imports of `fetch`, `http`, `https`, `net`, `dgram`, `undici`, or `WebSocket`. All Flagsmith traffic goes through the official CLI.
- **Captured fixtures are scrubbed:** Env SDK keys, tokens, emails, and UUIDs replaced with placeholders; tests scan for leaks (`SEC-5`).
- **Symlink containment:** Writes outside the repository root (`..` paths and symlink escapes) are rejected before touching disk.

---

## Documentation Index

| Document | Contents |
|---|---|
| [spec.md](./spec.md) | v2.0 engineering specification and full requirement contract |
| [AGENTS.md](./AGENTS.md) | Agent working contract and architecture boundaries |
| [CONTRIBUTING.md](./CONTRIBUTING.md) | Development rules and contribution guidelines |
| [SECURITY.md](./SECURITY.md) | Security guarantees and vulnerability reporting |
| [docs/demo-plan.md](./docs/demo-plan.md) | Canonical 3-minute live demo script and scene storyboard |
| [docs/verification-and-live-run.md](./docs/verification-and-live-run.md) | Full gate results and Track 4 live execution summary |
| [docs/live-flagsmith-run.md](./docs/live-flagsmith-run.md) | Live Flagsmith `v2.295.2` + CLI `v2.0.0` integration findings |
| [docs/live-skill-run.md](./docs/live-skill-run.md) | Track 4 Agent Skill live trace and measured token metrics |
| [docs/architecture-decisions.md](./docs/architecture-decisions.md) | Design rationale and spec evolution from v1 → v2 |
| [docs/research-pain-points.md](./docs/research-pain-points.md) | Developer pain points research and FlagGrad positioning |

---

## License

[MIT](./LICENSE)
