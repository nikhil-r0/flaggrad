# FlagGrad Verification Results & Live Track 4 Run Report

**Recorded:** 2026-11-28 (FlagGrad v2.0 build on `main`)  
**Target environment:** Self-hosted Flagsmith `v2.295.2` (`http://localhost:8000`) + Flagsmith CLI `v2.0.0` + Node.js `v24` / TypeScript `5.8.2`

---

## 1. Automated Gate & Requirement Contract Results

Commands executed after all v2.0 Ring 1 & Ring 2 implementation, fixture capture/scrubbing, and hygiene updates:

```bash
npm run verify:quickstart
FLAGGRAD_REQUIRE_CAPTURED=1 npm run gate
npm run status -- --e2e --strict
```

### Build & Suite Summary

| Check / Suite | Result | Details |
| --- | --- | --- |
| `npm run verify:quickstart` | **PASS** | `3` test files passed (`20 passed \| 1 todo (21)`), duration `4.63s` |
| `npm run typecheck` (`tsc --noEmit`) | **PASS** | Exit `0` |
| `npm test` (`vitest run --config vitest.config.ts`) | **PASS** | `15` passed \| `1` skipped (`tests/ring3-backlog.test.ts` all `todo`) (`129 passed \| 25 todo (154)`), duration `15.40s` |
| `npm run test:e2e` (`vitest run --config vitest.e2e.config.ts`) | **PASS** | `1` file passed (`5 passed (5)`), duration `26.35s` |
| `npm run status` (unit/integration) | **PASS** | `166 requirements \| PASS=137 FAIL=0 BACKLOG=29 (unit/integration only; pass --e2e to include E2E-*)` |
| `npm run status -- --e2e --strict` | **PASS** | `166 requirements \| PASS=141 FAIL=0 BACKLOG=25 (with E2E)` — **141/141 P0 PASS** |
| Live CLI smoke (`doctor` + `candidates`) | **PASS** | `flaggrad doctor --json` exited `0`; `flaggrad candidates --environment "$FLAGSMITH_ENVIRONMENT" --json` exited `0` |

### Per-File Vitest Breakdown

| Test File | Vitest Output | Duration | Coverage Scope |
| --- | --- | ---: | --- |
| `tests/plan-and-repo.test.ts` | `12 tests` (`12 passed`) | `1867ms` | Plan v2 hashes, `.flaggrad/` & `--out` dirty-check bypass, `PLN-11` expiry, `git` gateway, rollback |
| `tests/codemod.test.ts` | `19 tests` (`19 passed`) | `1483ms` | Golden AST codemods, fail-closed early return, `fast-check` Experiment SDK properties, Node `vm` log equivalence |
| `tests/cli-and-demos.test.ts` | `11 tests` (`11 passed`) | `2868ms` | CLI exit codes (`0, 2, 10, 11, 12, 13, 14, 20`), `TOK-1`/`TOK-2`, `DEM-1`–`DEM-7`, in-repo snapshot + `--out` e2e |
| `tests/verify.test.ts` | `4 tests \| 2 skipped` (`2 passed`) | `1163ms` | `VER-1`/`VER-2` sanitized runner + atomic restore on verification failure |
| `tests/archive.test.ts` | `8 tests` (`8 passed`) | `825ms` | `--confirm-deployed`, `--ref` isolation, fresh protected/unknown-tag/archived refetch, call counts |
| `tests/candidates.test.ts` | `3 tests \| 1 skipped` (`2 passed`) | `485ms` | `CND-1`–`CND-3` experiment candidate ranking & token budget |
| `tests/static-guardrails.test.ts` | `6 tests` (`6 passed`) | `127ms` | Pure-core isolation (`ADP-7`), no shell/eval (`SEC-4`), fixture scrubbing (`SEC-5`), no network calls (`SEC-6`) |
| `tests/report.test.ts` | `3 tests` (`3 passed`) | `405ms` | `RPT-1`–`RPT-4` HTML & JSON graduation report generation + env key redaction (`SEC-5`) |
| `tests/doctor.test.ts` | `4 tests \| 1 skipped` (`3 passed`) | `637ms` | `DOC-1`–`DOC-3`, `DOC-5` warehouse connection check (`warehouse-connections/`) |
| `tests/readiness.test.ts` | `25 tests \| 2 skipped` (`23 passed`) | `151ms` | Readiness rules (`RDY-1`–`RDY-25`), `fast-check` properties, `deepFreeze`, wording guard |
| `tests/scanner.test.ts` | `16 tests \| 2 skipped` (`14 passed`) | `134ms` | TypeScript/JS AST flag detection, Experiment SDK (`SCN-17`/`SCN-18`), test-ref split, CRLF/Unicode |
| `tests/winner-and-snapshot.test.ts` | `8 tests \| 1 skipped` (`7 passed`) | `140ms` | `WIN-1`–`WIN-4` variation key/value resolution & `SNP-1`–`SNP-3` SRM snapshot persistence |
| `tests/flagsmith-adapter.test.ts` | `6 tests` (`6 passed`) | `75ms` | Host-scoped auth, CLI arg validation, `v2+` check, captured & negative sample/tag fixtures |
| `tests/skill-and-traceability.test.ts` | `8 tests` (`8 passed`) | `87ms` | `SKL-1`–`SKL-7` validation + `TRC-1` full spec traceability |
| `tests/release-hygiene.test.ts` | `5 tests` (`5 passed`) | `24ms` | `REL-1`–`REL-5` Compose stack, `CONTRIBUTING.md`, `SECURITY.md`, CI workflow, quickstart check |
| `tests/ring3-backlog.test.ts` | `16 tests \| 16 skipped` (`todo`) | — | Ring 3 `[P1]` backlog placeholders |
| `tests/e2e/flagsmith.e2e.test.ts` | `5 tests` (`5 passed`) | `23972ms` | Live Docker Flagsmith `v2.295.2` + `flagsmith` CLI `v2.0.0` (`E2E-1`–`E2E-4`, `WIN-1` `key !== value`) |

### Intentionally Deferred `P1` Backlog (`25` items across spec v2.0)

Ring 3 stretch capabilities and P1 enhancements (`RDY-6`, `SCN-13`, `SCN-14`, CI/PR integration, ledger, workspace scan, and related backlog items) remain gated as `it.todo` in Vitest (`BACKLOG=25`, tracked under `TRC-1`).

All `141` `[P0]` requirements are `PASS` with `0` failures.

---

## 2. Live Track 4 Agent Skill Execution (`skills/flaggrad-graduate/SKILL.md`)

- **Subagent session:** `a4de22f9-bdad-46bc-9548-5ec0e6a3cfc7` (`SkillExecutor`, model `gemini-4-hydrogen-high`)
- **Isolated live experiment:** Experiment `4`, feature `checkout_skill_1795861932264`, winner `express` (kept separate from demo experiment `3` / `checkout_v3`)
- **Sample repo:** `/tmp/flaggrad-skill-demo-app` (`main` branch, TypeScript checkout module + `node --test` test suite)

### Step-by-Step Outcome

1. **Inspect (`exit 0`):** `flaggrad experiment inspect 4 --environment <PROD_ENV_KEY> --json` returned `status: "completed"`, `resultsAvailable: true`, `sample: "sufficient"`, `srm: "unknown"`, `srmPValue: null`, `isFinal: false`, variants `["control", "express"]`.
2. **Dry-run readiness & codemod scan (`exit 11` -> `NEEDS_REVIEW`):** `flaggrad graduate checkout_skill_1795861932264 --experiment 4 --environment <PROD_ENV_KEY> --environments <PROD_ENV_KEY>,<DEV_ENV_KEY> --winner express --dry-run --json` surfaced `ENV_DISAGREEMENT` and `SRM_UNKNOWN` (Flagsmith `2.295.2` resets `srm_p_value` to `null` after 100% winner rollout).
   - *Live bug caught & fixed during Step 2:* Invoking `~/.local/bin/flaggrad` via symlink exited silently because `src/bin.ts` compared `import.meta.url` to `pathToFileURL(process.argv[1]).href` without resolving symlinks. Updated `src/bin.ts` to use `fs.realpathSync(process.argv[1])`, rebuilt (`npm run build`), and resumed the workflow.
3. **Checkpoint 1 — Plan generation (`exit 0`):** With `--ack ENV_DISAGREEMENT,SRM_UNKNOWN --out graduation-plan.json`, `flaggrad graduate` returned `decision: "READY_AFTER_MANUAL_REVIEW"`, `planHash: 0fe164d4d8849f3b85cb750e774330e6fcdce9383a9dd663967ff68a26eaf3a7`, approval token `0fe164d4d884`, target `src/checkout.ts`, `affectedTests: []`, and stopped for user approval.
4. **Apply, verify, commit — Checkpoint 2 (`exit 0`):**
   - `flaggrad plan apply graduation-plan.json --approve 0fe164d4d884 --json` exited `0` (`ok: true`, modified `src/checkout.ts`).
   - `npm test` (`node --test tests/*.mjs`) exited `0` (`1` passed, `0` failed, `0` skipped).
   - Committed on `main` at `9fc483cc755131ff5842e711b28eb3033ce258da` and stopped to confirm production deployment before archival.
5. **Post-deploy dry-run archive check (`exit 13`):** `flaggrad archive checkout_skill_1795861932264 --ref main --dry-run --json` scanned `4` files at `main@9fc483cc755131ff5842e711b28eb3033ce258da` with `0` warnings and refused (`DEPLOY_NOT_CONFIRMED`) because `--confirm-deployed` was omitted.
6. **Confirmed archive (`exit 0`):** `flaggrad archive checkout_skill_1795861932264 --ref main --confirm-deployed --json` exited `0` (`archived: true`, `filesScanned: 4`, `warnings: []`). No `flagsmith feature update` command was called directly.

---

## 3. Measured Token & CLI JSON Footprint

### `SKILL.md` & CLI `--json` Responses (`SKL-4` / `TOK-1`)

| Artifact / Command | Exit Code | Compact JSON Chars | Pretty JSON Chars | Est. Tokens (`ceil(chars/4)`) | Budget (`spec.md`) |
| --- | ---: | ---: | ---: | ---: | --- |
| `skills/flaggrad-graduate/SKILL.md` (at v1.1 run) | — | `2,312` chars (`52` lines) | — | `578` | `<= 300` lines, `<= 2,500` tokens (`SKL-4`) |
| `skills/flaggrad-graduate/SKILL.md` (current v2.0) | — | `3,078` chars (`62` lines) | — | `770` | `<= 300` lines, `<= 2,500` tokens (`SKL-4`) |
| `flaggrad experiment inspect 4 --json` | `0` | `411` | `493` | `103` | `<= 1,500` chars (`TOK-1`) |
| `flaggrad graduate ... --dry-run --json` | `11` | `722` | `890` | `181` | `<= 3,000` chars (`TOK-1`) |
| `flaggrad graduate ... --out graduation-plan.json --json` | `0` | `763` | `935` | `191` | `<= 3,000` chars (`TOK-1`) |
| `flaggrad plan apply ... --json` | `0` | `250` | `296` | `63` | — |
| `flaggrad archive ... --dry-run --json` | `13` | `563` | `615` | `141` | — |
| `flaggrad archive ... --confirm-deployed --json` | `0` | `332` | `370` | `83` | — |
| **Total CLI JSON outputs (all 6 steps)** | — | **`3,041`** | **`3,599`** | **`762`** | — |

### Full Live Agent Session (`SkillExecutor` Transcript)

Measured across all `32` `PLANNER_RESPONSE` entries in `transcript_full.jsonl` (including both human-in-the-loop checkpoints and diagnosing the symlink entrypoint before rebuild):

- **Model:** `gemini-4-hydrogen-high`
- **Uncached input tokens (sum):** `89,311`
- **Cache-read input tokens (sum):** `501,435` (prompt caching across 32 turns; kept distinct from uncached input)
- **Output tokens (sum):** `10,205`
- **Final turn context window:** `29,498` tokens (`3,463` uncached input + `26,035` cache-read input)

---

## 4. Controlled Benchmark Run: With vs. Without FlagGrad (Measured Directly)

To evaluate the efficiency and token savings of the Track 4 Agent Skill (`skills/flaggrad-graduate/SKILL.md`), a controlled head-to-head benchmark was executed comparing a baseline agent against the FlagGrad-assisted agent.

### Benchmark Setup & Methodology

- **Task:** Graduate completed experiment `7` for feature `checkout_bench_exp` in an isolated 6-file TypeScript repository using Flagsmith's Experiment SDK (`getExperimentFlag`, `trackExposureEvent`, `trackEvent`).
- **Model:** `gemini-4-hydrogen-high` (identical model for both arms).
- **Target Repositories:** Twin 6-file repositories (`/tmp/flaggrad-bench-baseline` and `/tmp/flaggrad-bench-flaggrad`) containing `src/renderCta.ts`, `src/pricing.ts`, `src/analytics.ts`, `src/flags.ts`, `package.json`, and `tests/checkout.test.mjs`.
- **Completion Criteria:** Both agents were required to execute the same checklist:
  1. Inspect experiment status, sample sufficiency, SRM metrics, and resolve variation `key` vs. served `value`.
  2. Verify feature protection tags (`is_permanent`, `permanent`) and archival status.
  3. Validate multi-environment parity between Development and Production.
  4. Scan repository for flag references.
  5. **Checkpoint 1:** Stop before modifying code; present findings and ask for user approval.
  6. Apply code changes (graduating the winner while preserving sibling flags and `trackEvent` conversion telemetry intact), run tests, and commit on `main`.
  7. **Checkpoint 2:** Stop before archiving; require user confirmation of production deployment.
  8. Verify zero remaining code references at `main` and archive the flag in Flagsmith.
- **Arms Tested:**
  - **Baseline Arm (Subagent `edaff5fa-199b-4550-8e71-c1973c7382e7`):** Autonomous agent given the official `flagsmith` CLI (`v2.0.0`) and standard developer tools (`git`, `node`).
  - **FlagGrad Arm (Subagent `5b454b0f-9a8e-4fe4-a436-532a64a8d91b`):** Autonomous agent guided by `skills/flaggrad-graduate/SKILL.md` delegating evidence verification, AST codemods, `--verify` tests, and archive checks to `flaggrad --json`.

### Head-to-Head Measured Results

| Metric / Dimension | Baseline (Agent + `flagsmith` CLI) | FlagGrad (Agent + `SKILL.md`) | Improvement / Delta |
| --- | ---: | ---: | --- |
| **Turns** | `24` | `28` | `+4` turns (strict human checkpoints) |
| **Execution Duration** | `280s` | `284s` | `+4s` (deterministic verification & tests) |
| **Uncached Input Tokens** | `75,798` | `78,208` | `+3.2%` (skill preamble) |
| **Cache-Read Input Tokens** | `619,564` | `398,766` | **`-35.6%` savings** |
| **Total Input Tokens** | `695,362` | `476,974` | **`-31.4%` savings** |
| **Output Tokens Generated** | `12,400` | `8,180` | **`-34.0%` savings (`-4,220` tokens)** |
| **Final Context Window** | `43,095` tokens | `25,920` tokens | **`-39.9%` reduction (`-17,175` tokens)** |
| **Total Tool Calls** | `27` | `22` | **`-18.5%` fewer tool calls** |
| **Production Files Read by LLM** | `5` files (entire repo read) | **`0` files** | **`-100%` (zero prod code in context)** |
| **Production Files Edited by LLM** | `1` file (`1,240` LLM edit tokens) | **`0` files** | **`-100%` (zero LLM AST emissions)** |
| **Test Files Edited by LLM** | `1` file (`tests/checkout.test.mjs`) | `1` file | Identical test adjustment |
| **Raw Flagsmith CLI / API Calls** | `11` trial-and-error queries | **`0` raw calls** | `14` structured `flaggrad` CLI calls |
| **AST Codemod Fidelity** | LLM-generated code rewrite | Deterministic compiler AST | **100% byte-for-byte fidelity** |

### Division of Labor & Architecture Insights

1. **Zero Production Code in Agent Context:**
   - The Baseline agent had to read `src/renderCta.ts`, `src/pricing.ts`, `src/analytics.ts`, `src/flags.ts`, and `package.json` into its prompt context to locate flag occurrences.
   - The FlagGrad agent relied on `flaggrad graduate --dry-run --json` to locate target files and ranges, reading **0 production source files** into context.
2. **Zero Production Code Emitted by LLM:**
   - The Baseline agent drafted and emitted the complete replacement for `src/renderCta.ts` using LLM output tokens, introducing risks of accidental syntax errors or subtle logic shifts.
   - The FlagGrad agent used `flaggrad plan apply graduation-plan.json --approve <token> --verify "npm test" --json` to apply the deterministic TypeScript compiler AST transform, generating **0 production code tokens from the LLM**.
3. **39.9% Smaller Context Window:**
   - Because FlagGrad emits concise, token-budgeted JSON payloads (`TOK-1`), the agent's context window grew to only **`25,920` tokens** compared to **`43,095` tokens** for the baseline agent.
4. **Reproducibility:**
   - Run the automated benchmark runner locally via:
     ```bash
     npm run bench
     ```
   - Pass `--json` to output structured benchmark metrics:
     ```bash
     npm run bench -- --json
     ```

