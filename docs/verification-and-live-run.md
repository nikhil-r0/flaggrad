# FlagGrad Verification Results & Live Track 4 Run Report

**Recorded:** 2026-11-28 (latest hardened build on `main`)  
**Target environment:** Self-hosted Flagsmith `v2.295.2` (`http://localhost:8000`) + Flagsmith CLI `v2.0.0` + Node.js `v24` / TypeScript `5.8.2`

---

## 1. Automated Gate & Requirement Contract Results

Commands executed after the final hardening edits (winner/occurrence sample validation, `TagEvidenceResult` unknown state, `SEGMENT_OVERRIDES_PRESENT`, symlink escape check, and mode preservation) and build (`npm run build`):

```bash
npm run build
FLAGGRAD_REQUIRE_CAPTURED=1 npm run gate
npm run status -- --e2e --strict
```

### Build & Suite Summary

| Check / Suite | Result | Details |
| --- | --- | --- |
| `npm run build` (`tsc -p tsconfig.json`) | **PASS** | Exit `0` |
| `npm run typecheck` (`tsc --noEmit`) | **PASS** | Exit `0` |
| `npm test` (`vitest run --config vitest.config.ts`) | **PASS** | `9` files passed (`87 passed \| 3 todo (90)`), duration `16.32s` |
| `npm run test:e2e` (`vitest run --config vitest.e2e.config.ts`) | **PASS** | `1` file passed (`4 passed (4)`), duration `11.87s` |
| `npm run status` (unit/integration) | **PASS** | `104 requirements \| PASS=97 FAIL=0 BACKLOG=7` (`E2E-*` excluded without `--e2e`) |
| `npm run status -- --e2e --strict` | **PASS** | `104 requirements \| PASS=101 FAIL=0 BACKLOG=3 (with E2E)` — **101/101 P0 PASS** |

### Per-File Vitest Breakdown

| Test File | Tests Executed | Duration | Coverage Scope |
| --- | --- | ---: | --- |
| `tests/readiness.test.ts` | `20 passed \| 1 skipped (21)` (`RDY-6` `[P1]` `todo`) | `167ms` | Readiness rules, `fast-check` properties, `deepFreeze`, wording guard |
| `tests/scanner.test.ts` | `12 passed \| 2 skipped (14)` (`SCN-13`, `SCN-14` `[P1]` `todo`) | `297ms` | TypeScript/JS AST flag detection, test-ref split, CRLF/Unicode, `parseDiagnostics` |
| `tests/codemod.test.ts` | `13 passed (13)` | `1124ms` | Golden AST codemods, idempotency, Node `vm` differential semantic equivalence |
| `tests/plan-and-repo.test.ts` | `11 passed (11)` | `3917ms` | Cryptographic hashes, real `git` gateway, multi-file mode-preserving rollback, symlink/`../` guard |
| `tests/archive.test.ts` | `7 passed (7)` | `2436ms` | `--confirm-deployed`, `--ref` isolation, fresh protected/unknown-tag/archived refetch, call counts |
| `tests/flagsmith-adapter.test.ts` | `6 passed (6)` | `72ms` | Host-scoped auth, CLI arg validation, `v2+` check, captured & negative sample/tag fixtures |
| `tests/cli-and-demos.test.ts` | `7 passed (7)` | `4841ms` | CLI exit codes (`0, 2, 10, 11, 12, 13, 14, 20`), `TOK-1`/`TOK-2`, `DEM-1`–`DEM-3` |
| `tests/static-guardrails.test.ts` | `4 passed (4)` | `96ms` | Pure-core import isolation (`ADP-7`), no shell/eval (`SEC-4`), `FLAGGRAD_REQUIRE_CAPTURED=1` |
| `tests/skill-and-traceability.test.ts` | `7 passed (7)` | `25ms` | `SKL-1`–`SKL-6` validation + `TRC-1` full spec traceability |
| `tests/e2e/flagsmith.e2e.test.ts` | `4 passed (4)` | `9399ms` | Live Docker Flagsmith `v2.295.2` + `flagsmith` CLI `v2.0.0` (`E2E-1`–`E2E-4`) |

### Intentionally Deferred `P1` Backlog (`3` items)

- `RDY-6` `[P1]`: Unhealthy Feature Health -> `BLOCKED` (`HEALTH_UNHEALTHY`)
- `SCN-13` `[P1]`: Same-file `const` string binding resolution
- `SCN-14` `[P1]`: Early-return guards (`if (flag) { return A } return B`)

All `101` `[P0]` requirements are `PASS` with `0` failures.

---

## 2. Live Track 4 Agent Skill Execution (`skills/flaggrad-graduate/SKILL.md`)

- **Subagent session:** `a4de22f9-bdad-46bc-9548-5ec0e6a3cfc7` (`SkillExecutor`, model `gemini-4-hydrogen-high`)
- **Isolated live experiment:** Experiment `4`, feature `checkout_skill_1795861932264`, winner `express` (kept separate from demo experiment `3` / `checkout_v3`)
- **Sample repo:** `/tmp/flaggrad-skill-demo-app` (`main` branch, TypeScript checkout module + `node --test` test suite)

### Step-by-Step Outcome

1. **Inspect (`exit 0`):** `flaggrad experiment inspect 4 --environment Qc5m7bw7NjVmdzsNnNpaF5 --json` returned `status: "completed"`, `resultsAvailable: true`, `sample: "sufficient"`, `srm: "unknown"`, `srmPValue: null`, `isFinal: false`, variants `["control", "express"]`.
2. **Dry-run readiness & codemod scan (`exit 11` -> `NEEDS_REVIEW`):** `flaggrad graduate checkout_skill_1795861932264 --experiment 4 --environment Qc5m7bw7NjVmdzsNnNpaF5 --environments Qc5m7bw7NjVmdzsNnNpaF5,ConfXg6L4TVgv3Fgmnum2v --winner express --dry-run --json` surfaced `ENV_DISAGREEMENT` and `SRM_UNKNOWN` (Flagsmith `2.295.2` resets `srm_p_value` to `null` after 100% winner rollout).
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
| `skills/flaggrad-graduate/SKILL.md` | — | `2,312` chars (`52` lines) | — | `578` | `<= 300` lines, `<= 2,500` tokens (`SKL-4`) |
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
