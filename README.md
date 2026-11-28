# FlagGrad

> **Every experiment deserves an ending.**
> Graduate a winning Flagsmith experiment into permanent code: verify the evidence, remove the losing branch, test the migration, and retire the flag only after the change is deployed.

FlagGrad does **not** decide which experiment should win. Flagsmith supplies the experiment evidence, the developer selects the winning variation, and FlagGrad verifies whether that decision can be translated into permanent code, applies deterministic TypeScript/JavaScript AST codemods behind cryptographic review plans, and archives the flag only after deployment is confirmed.

FlagGrad never claims a flag is ready to delete outright — only that code changes are backed by verified evidence (`READY` / `READY_AFTER_MANUAL_REVIEW`) and that a specific git ref (`ref@commit`) was scanned before archival.

---

## Architecture

```text
  flaggrad CLI (src/bin.ts)
         │
         ▼
  ┌──────────────────────────────────────────────────────────┐
  │ Pure Core (no fs, child_process, network, or adapters)   │
  │                                                          │
  │  readiness.ts ──► scanner.ts ──► codemod.ts ──► plan.ts  │
  │  cliSpec.ts   ──► cli.ts     ──► archive.ts              │
  └──────────────────────────▲───────────────────────────────┘
                             │ typed boundary (normalized models)
         ┌───────────────────┴───────────────────┐
         ▼                                       ▼
  FlagsmithCli (src/flagsmith/)           GitRepo (src/repo.ts)
  - wraps `flagsmith` CLI v2.0.0          - git ref resolution & dirty checks
  - host-scoped auth + secret redaction   - atomic multi-file writes & rollback
  - REST fallback for stripped fields     - content reads at `--ref`
```

---

## 2-Minute Self-Hosted Quickstart (Track 3)

### Prerequisites

- Node.js `>= 20` and `git`
- Flagsmith CLI `v2.0.0` (`flagsmith` on `PATH`)
- Self-hosted Flagsmith `v2.295.2` running locally on `http://localhost:8000` (for example via Flagsmith's `docker compose up -d`)

### 1. Install, build, and seed self-hosted Flagsmith

```bash
npm install
npm run build

# Idempotently seeds org, Master API key, dev/prod envs, protected_checkout,
# and completed experiment checkout_v3 (200 exposures), then prints env exports:
npm run seed:demo
```

Copy and run the `export` lines printed by `npm run seed:demo` (note the host-scoped credential env var required by Flagsmith CLI `v2.0.0`):

```bash
export FLAGSMITH_API_URL=http://localhost:8000
export FLAGSMITH_API_KEY_localhost_8000="<printed-master-api-key>"
export FLAGSMITH_ORGANISATION="<org-id>"
export FLAGSMITH_PROJECT="<project-id>"
export FLAGSMITH_ENVIRONMENT="<prod-env-key>"
export FLAGGRAD_DEV_ENV="<dev-env-key>"
export FLAGGRAD_E2E_EXPERIMENT_ID="<experiment-id>"
```

*(Optional)* Expose `flaggrad` globally or via symlink:

```bash
npm link   # or: ln -sf "$(pwd)/dist/bin.js" ~/.local/bin/flaggrad
```

### 2. Inspect, dry-run, review, apply, and archive

```bash
# 1. Inspect the completed Flagsmith experiment
flaggrad experiment inspect "$FLAGGRAD_E2E_EXPERIMENT_ID" \
  --environment "$FLAGSMITH_ENVIRONMENT" --json

# 2. Dry-run graduation against your repo (pauses with exit 11 if manual review is needed, e.g. SRM_UNKNOWN)
flaggrad graduate checkout_v3 \
  --experiment "$FLAGGRAD_E2E_EXPERIMENT_ID" \
  --environment "$FLAGSMITH_ENVIRONMENT" \
  --environments "$FLAGSMITH_ENVIRONMENT,$FLAGGRAD_DEV_ENV" \
  --winner B \
  --dry-run --json

# 3. Acknowledge reviewable warnings and write a deterministic plan
flaggrad graduate checkout_v3 \
  --experiment "$FLAGGRAD_E2E_EXPERIMENT_ID" \
  --environment "$FLAGSMITH_ENVIRONMENT" \
  --environments "$FLAGSMITH_ENVIRONMENT,$FLAGGRAD_DEV_ENV" \
  --winner B \
  --ack SRM_UNKNOWN,ENV_DISAGREEMENT \
  --out graduation-plan.json --json

# 4. Apply the plan using the 12-char approval token emitted in step 3
flaggrad plan apply graduation-plan.json --approve "<12-char-token>" --json

# 5. Run your tests, commit & deploy, then verify the deployed ref and archive
flaggrad archive checkout_v3 --ref main --dry-run --json
flaggrad archive checkout_v3 --ref main --confirm-deployed --json
```

---

## Supported Patterns & Explicit Limitations

FlagGrad uses the TypeScript compiler AST (`typescript`) for both `.ts`/`.tsx` and `.js`/`.jsx`/`.mjs`/`.cjs` files and guarantees byte-exact untouched slices plus idempotency (`apply(apply(src)) === apply(src)`).

| Category | Handled / Behavior | What Stays Untouched (Explicit Non-Goals) |
| --- | --- | --- |
| `boolean_if` | `if (client.hasFeature("flag")) { ... } [else ...]` and `if (client.isFeatureEnabled("flag")) { ... } [else ...]` | Negated conditions (`!hasFeature("flag")`, flagged `negated_condition`), compound `&&`/`||` (`compound_condition`), bare assignments (`unsupported_condition_shape`), early returns without `else` (`early_return_form`), aliased/dynamic keys -> left untouched |
| `boolean_ternary` | `client.hasFeature("flag") ? A : B` and `client.isFeatureEnabled("flag") ? A : B`, plus JSX `{cond ? <A /> : <B />}` container unwrapping | Dynamic keys (`hasFeature(varName)`), custom methods not configured via options, or compound conditions -> flagged `uncertain` |
| `variant_ternary` | `client.getValue("flag") === "winner" ? A : B` (strict `===` / `!==` only) and `getFeatureValue(...)`, including `--winner control` rollbacks | Loose `==`/`!=`, `switch` statements, and nested dispatch tables -> left untouched (`uncertain`) |
| Lexical scoping | Preserves `{ ... }` block wrappers when `const`, `let`, `class`, or `function` declarations exist inside the kept branch | Cross-file macro expansion or `eval` patterns -> flagged `uncertain` |
| Parse safety | Syntax errors detected via TypeScript `parseDiagnostics` emit `unparseable_file` instead of guessing partial AST edits | Broken/unparseable source files |
| Test files | Flag references in `*.test.*`, `*.spec.*`, `tests/`, `__tests__/` are recorded under `affectedTests` | Test code is **never** mutated automatically (test references still block `archive` under `REFERENCES_REMAIN`) |

---

## Real Flagsmith `v2.295.2` + CLI `v2.0.0` Quirks Handled

Building against live self-hosted Flagsmith (`v2.295.2`) and `flagsmith` CLI (`v2.0.0`) uncovered four real-world behaviors that FlagGrad handles explicitly (covered by 12 captured fixtures in [`tests/fixtures/captured/`](./tests/fixtures/captured)):

1. **Host-scoped CLI credentials:** `flagsmith` CLI `v2.0.0` does not read a plain `FLAGSMITH_API_KEY` env var for custom hosts; it looks up `FLAGSMITH_API_KEY_<host_with_underscores>` (e.g. `FLAGSMITH_API_KEY_localhost_8000`), resolved and redacted consistently across adapters and errors.
2. **Stripped metadata on `flagsmith feature get`:** The CLI subcommand omits `tags` and `is_archived`, so FlagGrad supplements feature metadata with direct `/api/v1/projects/<projectId>/features/<featureId>/` and `tags/` fetches (preventing false misses on protected tags like `protected_checkout`).
3. **Post-rollout `srm_p_value: null` (`SRM_UNKNOWN`):** When Flagsmith `2.295.2` completes an experiment and rolls out 100% to a winner, `srm_p_value` is emitted as `null`. FlagGrad surfaces this honestly as `NEEDS_REVIEW` (`SRM_UNKNOWN`) rather than fabricating a green check, requiring `--ack SRM_UNKNOWN`.
4. **Refresh throttle & snapshot drift (`FLAGSMITH_DRIFT`):** Flagsmith's `results/refresh/` endpoint enforces a 5-minute throttle window. FlagGrad hashes canonical Flagsmith evidence into `evidenceHash` (excluding `fetchedAt` and code findings) and refuses `plan apply` (`exit 12`) if the Flagsmith state changed after plan generation.

---

## Track 4 Agent Skill (`skills/flaggrad-graduate`)

[`skills/flaggrad-graduate/SKILL.md`](./skills/flaggrad-graduate/SKILL.md) guides coding agents through the full 6-step graduation flow with two mandatory human-in-the-loop checkpoints:

- **Checkpoint 1:** Pause after `graduate --out graduation-plan.json` and require explicit user approval before running `plan apply --approve <token>`.
- **Checkpoint 2:** Pause after tests and git commit and require deployment confirmation before running `archive --confirm-deployed`.

### Live Execution & Token Measurements

Executed live against self-hosted Flagsmith `v2.295.2` on isolated experiment `4` (`checkout_skill_1795861932264`, winner `express`) in [`docs/live-skill-run.md`](./docs/live-skill-run.md):

- **Skill size (`SKL-4`):** `52` lines, `2,312` chars (`578` estimated tokens — budget `<= 300` lines / `<= 2,500` tokens).
- **CLI JSON payload size (`TOK-1`):** `411` chars for `experiment inspect`, `722` chars for `graduate --dry-run`, `763` chars for `graduate --out`, `250` chars for `plan apply`, `563` chars for `archive --dry-run`, and `332` chars for `archive --confirm-deployed` (`3,041` compact chars total across all 6 steps; limits are `<= 1,500` chars inspect / `<= 3,000` chars graduate).
- **Full subagent session (`gemini-4-hydrogen-high`, `32` planner turns):** `89,311` uncached input tokens, `501,435` cache-read input tokens, and `10,205` output tokens across the full multi-turn transcript (with prompt caching; final turn context window = `29,498` tokens).

---

## Verification & Requirement Contract

Every requirement ID in [`spec.md`](./spec.md) (`104` total: `101` P0 + `3` P1 backlog) maps directly to the Vitest suite via [`scripts/status.ts`](./scripts/status.ts). Run the full gate (typecheck, offline pure-core/property/`vm`/captured-fixture tests, live Docker Flagsmith E2E suite, and strict status audit):

```bash
npm run build
# With Flagsmith running on :8000 and seed env exports sourced:
FLAGGRAD_REQUIRE_CAPTURED=1 npm run gate
npm run status -- --e2e --strict
```

---

## Documentation Index

- [spec.md](./spec.md) — frozen `v1.1` engineering specification and requirement contract
- [AGENTS.md](./AGENTS.md) — agent working contract, architecture boundaries, and verification checklist
- [docs/demo-plan.md](./docs/demo-plan.md) — step-by-step live demo and video recording plan
- [docs/verification-and-live-run.md](./docs/verification-and-live-run.md) — full gate results and Track 4 live execution summary
- [docs/live-flagsmith-run.md](./docs/live-flagsmith-run.md) — live Flagsmith `v2.295.2` + CLI `v2.0.0` integration findings
- [docs/live-skill-run.md](./docs/live-skill-run.md) — Track 4 Agent Skill live trace and measured token metrics
- [docs/architecture-decisions.md](./docs/architecture-decisions.md) — `v1` -> `v1.1` spec corrections
- [docs/research-pain-points.md](./docs/research-pain-points.md) — developer pain points research and positioning
- [docs/hackathon-playbook.md](./docs/hackathon-playbook.md) — demo guardrails (`SRM_UNKNOWN` / `FLAGSMITH_DRIFT`) and quick lookup guide
- [docs/test-harness-and-matrix.md](./docs/test-harness-and-matrix.md) — 4-layer test harness, edge-case matrix, and red-green tracker

## License

[MIT](./LICENSE)
