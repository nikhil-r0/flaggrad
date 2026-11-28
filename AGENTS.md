# AGENTS.md — FlagGrad Working Contract & Checklist

This file is the single source of truth for any AI coding agent or contributor working in `flaggrad`. Follow every rule below before writing code, updating `spec.md`, or committing.

---

## 1. Spec-to-Test Contract
- [spec.md](./spec.md) is the frozen engineering contract (`v1.1`).
- Every requirement ID (`RDY-*`, `SCN-*`, `CMD-*`, `PLN-*`, `ARC-*`, `CLI-*`, `TOK-*`, `ADP-*`, `SEC-*`, `SKL-*`, `DEM-*`, `FIX-*`, `E2E-*`, `TRC-*`) must map to tests.
  - **P0** requirements must have non-`todo` passing tests.
  - **P1** requirements must be marked `[P1]` and tracked (`todo` or implemented).
- Changing behavior requires updating `spec.md` and matching tests in the **same commit**.
- Before claiming work is complete, run:
  - `npm run typecheck`
  - `npm test` (unit/integration via `vitest.config.ts`)
  - `npm run status` (every P0 unit/integration requirement must report `PASS`; pass `-- --e2e --strict` to gate all `E2E-*` too)
  - When Flagsmith Docker is running: `npm run seed:demo` (idempotent local setup) and `FLAGGRAD_REQUIRE_CAPTURED=1 npm run gate`

---

## 2. Pure Core vs. Gateway Architecture (Hard Boundary)
- **Pure core modules (NO IO):**
  - `src/readiness.ts`, `src/scanner.ts`, `src/codemod.ts`, `src/plan.ts`, `src/archive.ts`, `src/cli.ts`, `src/cliSpec.ts`
  - Must **never** import `fs`, `node:fs`, `child_process`, `node:child_process`, `http`/`fetch`/network modules, or `src/flagsmith/*` / `src/repo.ts`.
- **Gateways (ALL IO lives here):**
  - `src/flagsmith/runner.ts` — the **only** module allowed to spawn `flagsmith` (always `execFile` with an argument array, **never** `exec`, **never** `shell: true`, **never** `eval` / `new Function`).
  - `src/repo.ts` (`GitRepo`) — the **only** module allowed to read/write repo files and run `git` (`execFile` without shell). Reject any path escaping the repo root (`SEC-3`).
- `src/plan.ts` multi-file apply must snapshot originals and roll back all touched files if any single write fails (`PLN-9`).

---

## 3. Flagsmith Self-Hosted & CLI v2+ Rules (Verified Against v2.295.2)
Always consult [docs/live-flagsmith-run.md](./docs/live-flagsmith-run.md) before changing `src/flagsmith/*`:
1. **Host-scoped credentials:** For any `--api-url` other than `https://api.flagsmith.com`, `flagsmith` CLI v2.0.0 ignores `FLAGSMITH_API_KEY` and requires `FLAGSMITH_API_KEY_<host>_<port>` (e.g. `FLAGSMITH_API_KEY_localhost_8000`).
2. **`feature get` strips fields:** `flagsmith feature get` and `feature list` omit `tags` and `is_archived`. Always also query `api/v1/projects/<project_id>/features/<feature_id>/` and `api/v1/projects/<project_id>/tags/` to check `is_permanent` tags and `is_archived`.
3. **Environment state:** Always use `flagsmith flag get <feature> -e <sdk_key> --json` per relevant environment (never infer env state from `feature get`).
4. **Statistical checks:**
   - `srm_p_value < 0.001` → `BLOCKED` (`SRM_FAILED`).
   - `srm_p_value === null` with valid results payload and `>= 100` total exposures → `NEEDS_REVIEW` (`SRM_UNKNOWN`, happens in Flagsmith `2.295.2` after completion sets env default to `100%` winner).
   - Missing/corrupt results → `BLOCKED` (`RESULTS_UNAVAILABLE`).
   - `< 50` identities per variant, `< 5` conversions (occurrence), or `inference[winner] === null` → `BLOCKED` (`SAMPLE_INSUFFICIENT`).
5. **Archive safety:** Re-fetch flag metadata immediately before `flagsmith feature update <flag> --archive`. Only 1 mutating call on success, 0 on refusal or `--dry-run`.

---

## 4. Security & Secret Hygiene
- **Never commit** API keys, Master API keys, passwords, `.env`, `flagsmith.json`, or generated `graduation-plan.json`.
- Redact all `FLAGSMITH_API_KEY*`, `*KEY*`, `*TOKEN*`, `*SECRET*`, `*PASSWORD*`, and `Api-Key`/`Token`/`Bearer` header values from errors, stdout, stderr, plans, and decision records (`SEC-1`, `SEC-2`).
- Validate feature names (`^[A-Za-z0-9_][A-Za-z0-9_.-]{0,149}$`) and API paths (no `..`, no leading `-`, no shell metacharacters) before spawning the CLI (`ADP-2`).

---

## 5. Fixtures, E2E & Agent Skill Checks
- Every Flagsmith fixture in `tests/fixtures/` must include `_meta.provenance` (`"assumed"` or `"captured"`) (`FIX-1`).
- Captured fixtures in `tests/fixtures/captured/` come from live CLI runs; when `FLAGGRAD_REQUIRE_CAPTURED=1`, no Flagsmith fixture may be `"assumed"` (`FIX-2`).
- `skills/flaggrad-graduate/SKILL.md` must:
  - Have valid YAML frontmatter (`name: flaggrad-graduate`, `description` 1–1024 chars).
  - Run **only** `flaggrad` commands (with `--json`) for Flagsmith operations—never raw `flagsmith ... --archive`.
  - Enforce **Checkpoint 1** (before `plan apply`) and **Checkpoint 2** (before `archive --confirm-deployed`).
  - Stay compact (`<= 300` lines, `<= 2500` estimated tokens).

---

## 6. Documentation Upkeep & Quick Lookup Map
- Whenever you discover a new Flagsmith API quirk, CLI behavior, or architecture decision during implementation or E2E runs, update `docs/` (especially [docs/live-flagsmith-run.md](./docs/live-flagsmith-run.md) and [docs/architecture-decisions.md](./docs/architecture-decisions.md)) in the same commit.
- Never claim `"safe to delete"` or `"safe to remove"` in report text, decision records, CLI output, or docs.

| Topic | Reference |
|---|---|
| Spec requirements, CLI contract, exit codes | [spec.md](./spec.md) |
| 4-layer test harness, edge-case matrix, `npm run status` | [docs/test-harness-and-matrix.md](./docs/test-harness-and-matrix.md) |
| Live Flagsmith `v2.295.2` & CLI `v2.0.0` quirks | [docs/live-flagsmith-run.md](./docs/live-flagsmith-run.md) |
| Spec `v1` → `v1.1` architecture decisions | [docs/architecture-decisions.md](./docs/architecture-decisions.md) |
| Pain points research & product positioning | [docs/research-pain-points.md](./docs/research-pain-points.md) |
| Final-stretch priorities, demo guardrails & submission | [docs/hackathon-playbook.md](./docs/hackathon-playbook.md) |
