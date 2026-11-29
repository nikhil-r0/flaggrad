# FlagGrad

> **Every experiment deserves an ending.**
> Graduate a winning Flagsmith experiment into permanent code: verify the evidence, remove the losing branch, prove the migration still works, and retire the flag only after the change is deployed.

FlagGrad does **not** decide which experiment should win. Flagsmith supplies the experiment evidence, the developer selects (or confirms Flagsmith's recorded) winning variation, and FlagGrad verifies whether that decision can be translated into permanent code, applies deterministic TypeScript/JavaScript AST codemods behind time-bounded SHA-256 review plans, runs project verification with automatic rollback on failure, and archives the flag only after deployment is confirmed.

FlagGrad never claims a flag is ready to delete outright — only that code changes are backed by verified evidence (`READY_FOR_CODEMOD` / `READY_AFTER_MANUAL_REVIEW`) and that a specific git ref (`ref@commit`) was scanned before archival.

---

## Tested Versions (`REL-3`)

| Component | Tested Version | Notes |
| --- | --- | --- |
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

---

## 2-Minute Self-Hosted Quickstart (`REL-1`)

### 1. Start pinned Flagsmith, build, seed, and run `doctor`

```bash
docker compose up -d
npm install
npm run build
npm run seed:demo
```

Copy and run the `export` lines printed by `npm run seed:demo`, then verify setup with `flaggrad doctor`:

```bash
export FLAGSMITH_API_URL=http://localhost:8000
export FLAGSMITH_API_KEY_localhost_8000="<printed-master-api-key>"
export FLAGSMITH_ORGANISATION="<org-id>"
export FLAGSMITH_PROJECT="<project-id>"
export FLAGSMITH_ENVIRONMENT="<prod-env-key>"
export FLAGGRAD_DEV_ENV="<dev-env-key>"
export FLAGGRAD_E2E_EXPERIMENT_ID="<experiment-id>"

flaggrad doctor --json
```

*(Optional)* Expose `flaggrad` globally or via symlink:

```bash
npm link   # or: ln -sf "$(pwd)/dist/bin.js" ~/.local/bin/flaggrad
```

### 2. Inspect, snapshot SRM, list candidates, graduate, verify, report, and archive

```bash
# 1. Inspect completed experiment or capture SRM snapshot before completion
flaggrad experiment inspect "$FLAGGRAD_E2E_EXPERIMENT_ID" \
  --environment "$FLAGSMITH_ENVIRONMENT" --json
flaggrad experiment snapshot "$FLAGGRAD_E2E_EXPERIMENT_ID" \
  --environment "$FLAGSMITH_ENVIRONMENT" --json

# 2. Check graduation backlog across completed experiments
flaggrad candidates --environment "$FLAGSMITH_ENVIRONMENT" --json

# 3. Dry-run graduation (--winner rollout uses Flagsmith's recorded completion winner)
flaggrad graduate checkout_v3 \
  --experiment "$FLAGGRAD_E2E_EXPERIMENT_ID" \
  --environment "$FLAGSMITH_ENVIRONMENT" \
  --environments "$FLAGSMITH_ENVIRONMENT,$FLAGGRAD_DEV_ENV" \
  --winner rollout \
  --dry-run --json

# 4. Write signed, time-bounded graduation plan (stores environmentId, zero SDK keys)
flaggrad graduate checkout_v3 \
  --experiment "$FLAGGRAD_E2E_EXPERIMENT_ID" \
  --environment "$FLAGSMITH_ENVIRONMENT" \
  --environments "$FLAGSMITH_ENVIRONMENT,$FLAGGRAD_DEV_ENV" \
  --winner B \
  --ack ENV_DISAGREEMENT,RESULTS_NOT_FINAL \
  --out graduation-plan.json --json

# 5. Generate offline HTML review report (optional)
flaggrad plan report graduation-plan.json --html graduation-report.html --json

# 6. Apply plan atomically AND verify with project tests (auto-restores all files on failure)
flaggrad plan apply graduation-plan.json --approve "<12-char-token>" --verify "npm test" --json

# 7. Commit, deploy, verify zero references at ref, and archive (reversible step before deletion)
flaggrad archive checkout_v3 --ref main --dry-run --json
flaggrad archive checkout_v3 --ref main --confirm-deployed --json
```

> **Archive vs. Delete:** Following Flagsmith's safety lifecycle, `flaggrad archive` only archives the feature in Flagsmith after verifying zero remaining code references at `--ref` and explicit `--confirm-deployed` attestation — leaving permanent deletion as a reversible follow-up decision in Flagsmith.

Run clean-checkout quickstart self-check:

```bash
npm run verify:quickstart
```

---

## Supported Patterns & Explicit Limitations

FlagGrad uses the TypeScript compiler AST (`typescript`) for **TypeScript/JavaScript only** (`.ts`, `.tsx`, `.js`, `.jsx`, `.mjs`, and `.cjs`), preserves byte-exact untouched slices, and guarantees idempotency (`apply(apply(src)) === apply(src)`). Server-side or mobile SDK calls in Python, Java, Go, Ruby, Dart, etc. are **out of scope** and left untouched.

| Category | Handled / Behavior | What Stays Untouched (Explicit Non-Goals) |
| --- | --- | --- |
| `boolean_if` | `if (client.hasFeature("flag")) { ... } [else ...]` and `if (client.isFeatureEnabled("flag")) { ... } [else ...]` | Negated conditions (`!hasFeature("flag")`, flagged `negated_condition`), compound `&&`/`||` (`compound_condition`), bare assignments (`unsupported_condition_shape`), early returns without `else` (`early_return_form`), aliased/dynamic keys -> left untouched |
| `boolean_ternary` | `client.hasFeature("flag") ? A : B` and `client.isFeatureEnabled("flag") ? A : B`, plus JSX `{cond ? <A /> : <B />}` container unwrapping | Dynamic keys (`hasFeature(varName)`), custom methods not configured via options, or compound conditions -> flagged `uncertain` |
| `variant_ternary` | `client.getValue("flag") === "winnerValue" ? A : B` (strict `===` / `!==` only) and `getFeatureValue(...)`; compares literals against variation served `value` (`WIN-1`), including `--winner control` / `rollout` | Loose `==`/`!=`, `switch` statements, literals matching no known variation value (`literal_matches_no_variant`), and nested dispatch tables -> left untouched (`uncertain`) |
| `experiment_sdk` | `getExperimentFlag("flag")`, React `useExperiment("flag")` (inline `?.value`, `?.variant`, `?.enabled` and single-scope `const flag = ...` bindings), and statement `trackExposureEvent("flag", ...)`; `trackEvent(...)` conversion calls are preserved untouched and listed in `plan.conversionEvents` | Unhandled binding properties (`flag.experiment?.inExperiment`), reassigned `let` bindings, or non-statement `trackExposureEvent` calls -> binding kept untouched (`uncertain`) |
| Lexical scoping | Preserves `{ ... }` block wrappers when `const`, `let`, `class`, or `function` declarations exist inside the kept branch | Cross-file macro expansion or `eval` patterns -> flagged `uncertain` |
| Parse safety | Syntax errors detected via TypeScript `parseDiagnostics` emit `unparseable_file` instead of guessing partial AST edits | Broken/unparseable source files |
| Test files | Flag references in `*.test.*`, `*.spec.*`, `tests/`, `__tests__/` are recorded under `affectedTests` | Test code is **never** mutated automatically (test references still block `archive` under `REFERENCES_REMAIN`) |

---

## Real Flagsmith `v2.295.2` + CLI `v2.0.0` Quirks Handled

Building against live self-hosted Flagsmith (`v2.295.2`) and `flagsmith` CLI (`v2.0.0`) uncovered four real-world behaviors handled directly by FlagGrad (verified in [`tests/fixtures/captured/`](./tests/fixtures/captured)):

1. **Host-scoped CLI credentials:** `flagsmith` CLI `v2.0.0` uses `FLAGSMITH_API_KEY_<host_with_underscores>` (e.g. `FLAGSMITH_API_KEY_localhost_8000`) for custom URLs, verified upfront by `flaggrad doctor`.
2. **Stripped metadata on `flagsmith feature get`:** `feature get` omits `tags` and `is_archived`; FlagGrad supplements via `api/v1/projects/<projectId>/features/<featureId>/` + `tags/` and fails closed as `PROTECTED_FLAG` if tag metadata is unresolved or unreadable.
3. **Post-rollout `srm_p_value: null` & `is_final`:** When Flagsmith `2.295.2` rolls out 100% to a winner at completion, `srm_p_value` becomes `null` even after a post-completion `results/refresh/` sets `is_final: true`. `flaggrad experiment snapshot` captures SRM integrity-hashed before completion so later graduation needs no `SRM_UNKNOWN` waiver (`SNP-*`, `RDY-23`).
4. **Variation `key` vs served `value`:** Flagsmith multivariate options store both a variation `key` and a typed served value (`string_value` / `integer_value` / `boolean_value`); `src/winner.ts` maps `key` → `value` explicitly so `variant_ternary` compares against the runtime value.

---

## Track 4 Agent Skill (`skills/flaggrad-graduate`)

[`skills/flaggrad-graduate/SKILL.md`](./skills/flaggrad-graduate/SKILL.md) starts with `flaggrad doctor --json` (`SKL-7`) and enforces two mandatory human-in-the-loop checkpoints:

- **Checkpoint 1:** Pause after `graduate --out graduation-plan.json` and require explicit user approval before running `plan apply --approve <token> --verify "<cmd>"`.
- **Checkpoint 2:** Pause after tests, commit, and deployment before running `archive --confirm-deployed`.

### Live Execution & Token Measurements

Recorded live against self-hosted Flagsmith `v2.295.2` on isolated experiment `4` (`checkout_skill_1795861932264`, winner `express`) in [`docs/live-skill-run.md`](./docs/live-skill-run.md):

- **Skill size (`SKL-4`):** compact markdown body under `300` lines / `2,500` estimated tokens.
- **CLI JSON payload size (`TOK-1`):** `411` chars (`experiment inspect`), `722` chars (`graduate --dry-run`), `763` chars (`graduate --out`), `250` chars (`plan apply`), `563` chars (`archive --dry-run`), `332` chars (`archive --confirm-deployed`).
- **Full subagent session (`32` planner turns):** `89,311` uncached input tokens, `501,435` cache-read input tokens, and `10,205` output tokens across the multi-turn transcript (with prompt caching; final turn context window = `29,498` tokens).

### Head-to-Head Benchmark: With vs. Without FlagGrad (Measured Directly)

A controlled benchmark comparing a baseline agent (`edaff5fa-199b-4550-8e71-c1973c7382e7`, using the official `flagsmith` CLI) against a FlagGrad-guided agent (`5b454b0f-9a8e-4fe4-a436-532a64a8d91b`, using `SKILL.md` + `flaggrad`) on experiment `7` (`checkout_bench_exp`) using model `gemini-4-hydrogen-high`:

| Metric / Dimension | Baseline (Agent + `flagsmith` CLI) | FlagGrad (Agent + `SKILL.md`) | Improvement / Delta |
| --- | ---: | ---: | --- |
| **Output Tokens Generated** | `12,400` | `8,180` | **`-34.0%` savings (`-4,220` tokens)** |
| **Final Context Window** | `43,095` tokens | `25,920` tokens | **`-39.9%` reduction (`-17,175` tokens)** |
| **Cache-Read Input Tokens** | `619,564` | `398,766` | **`-35.6%` savings** |
| **Production Files Read by LLM** | `5` files (entire repo read) | **`0` files** | **`-100%` (zero prod code in prompt context)** |
| **Production Files Edited by LLM** | `1` file (`1,240` edit tokens) | **`0` files** | **`-100%` (deterministic AST engine)** |
| **Raw Flagsmith CLI / API Queries** | `11` trial-and-error queries | **`0` raw calls** | `14` structured `flaggrad` calls |
| **AST Codemod Fidelity** | LLM-generated code rewrite | Deterministic compiler AST | **100% byte-for-byte fidelity** |

Run the reproducible benchmark locally:
```bash
npm run bench
```


---

## Verification & Requirement Contract

Every requirement ID in [`spec.md`](./spec.md) maps directly to the Vitest suite via [`scripts/status.ts`](./scripts/status.ts):

```bash
npm run build
# With Flagsmith running on :8000 and seed env exports sourced:
FLAGGRAD_REQUIRE_CAPTURED=1 npm run gate
npm run status -- --e2e --strict
```

---

## Documentation Index

- [spec.md](./spec.md) — `v2.0` engineering specification and requirement contract
- [AGENTS.md](./AGENTS.md) — agent working contract and architecture boundaries
- [CONTRIBUTING.md](./CONTRIBUTING.md) — development & contract rules
- [SECURITY.md](./SECURITY.md) — security guarantees & vulnerability reporting
- [docs/demo-plan.md](./docs/demo-plan.md) — canonical 3-minute live demo and recording script
- [docs/verification-and-live-run.md](./docs/verification-and-live-run.md) — full gate results and Track 4 live execution summary
- [docs/live-flagsmith-run.md](./docs/live-flagsmith-run.md) — live Flagsmith `v2.295.2` + CLI `v2.0.0` integration findings
- [docs/live-skill-run.md](./docs/live-skill-run.md) — Track 4 Agent Skill live trace and measured token metrics
- [docs/architecture-decisions.md](./docs/architecture-decisions.md) — design rationale & spec decisions
- [docs/research-pain-points.md](./docs/research-pain-points.md) — developer pain points research and positioning
- [docs/hackathon-playbook.md](./docs/hackathon-playbook.md) — submission checklist and recording guardrails

## License

[MIT](./LICENSE)
