# FlagGrad — Final-Stretch Execution, Demo & Submission Playbook

This playbook captures the high-leverage execution priorities, demo-recording guardrails, README/reproducibility standards, and a **When to Look Up What** routing map for the final stretch before submission (**Nov 29, 2026, 8 PM IST**).

---

## 1. When to Look Up What (Quick Routing Guide)

| When you are… | Look up… | Why |
|---|---|---|
| **Designing or checking core requirements, exit codes, CLI flags, or reason codes** | [spec.md](../spec.md) | Frozen `v1.1` contract linking every requirement ID (`RDY-*`, `SCN-*`, `CMD-*`, `PLN-*`, `ARC-*`, `CLI-*`, `SKL-*`, `E2E-*`) to tests. |
| **Starting a coding task, adding tests, or verifying boundaries** | [AGENTS.md](../AGENTS.md) | Pure-core vs. gateway rules, security/redaction rules, `npm run status` / `npm run gate` checks. |
| **Writing or debugging the Flagsmith CLI adapter / normalizers / seed scripts** | [docs/live-flagsmith-run.md](./live-flagsmith-run.md) & `tests/fixtures/captured/` | Exact Flagsmith `v2.295.2` API quirks, host-scoped CLI env vars (`FLAGSMITH_API_KEY_<host>_<port>`), and real captured JSON schemas. |
| **Checking why a spec rule changed from `v1` to `v1.1`** | [docs/architecture-decisions.md](./architecture-decisions.md) | Rationale for `flag get` vs `feature get`, lexical-scope preservation, `SRM_UNKNOWN`, `NO_APPLICABLE_CODEMOD`, and multi-file rollback. |
| **Writing README copy, pitch, or demo narrative** | [docs/research-pain-points.md](./research-pain-points.md) | Real developer pain points from GitHub/Reddit/HN explaining *why* FlagGrad exists vs. generic scanners. |
| **Preparing E2E, demo video, README quickstart, or Track 3/4 submission** | **This file** (`docs/hackathon-playbook.md`) | Demo script highlights (`SRM_UNKNOWN`, `FLAGSMITH_DRIFT` avoidance), one-command seed priority, and Track 3/4 submission checklist. |

---

## 2. High-Leverage Focus for the Final Stretch

### Priority 1: Lock Down Live E2E & Demo Scenarios First
1. **End-to-end before polish:** Verify `E2E-1..E2E-4` and `DEM-1` / `DEM-2` / `DEM-3` against live self-hosted Flagsmith (`http://localhost:8000`) before spending time on edge-case polish.
2. **One-command self-hosted seed script:** Setting up a self-hosted Flagsmith experiment hits 5+ non-obvious API quirks (explicit environment creation, `PATCH`ing `mv-options` `key`, creating the `flagsmith_database` `WarehouseConnection`, versioned metric definitions, `string` vs `unicode` rollout types). Bundle a one-command seed script (e.g., `npm run seed:demo`) so any judge can spin up Docker Flagsmith and reproduce `DEM-1`, `DEM-2`, and `DEM-3` in under 2 minutes without hitting those setup traps.

### Priority 2: Built-Out `README.md` & Live Token Measurements (Completed)
[README.md](../README.md) has been expanded and verified with:
- **One-line pitch & core boundary:** FlagGrad does *not* pick winners; Flagsmith provides the evidence, humans pick the winner, and FlagGrad verifies safe code graduation.
- **Architecture flow diagram:** Official `flagsmith` CLI v2+ + `GitRepo` → Pure Core (`scanner` → `codemod` → `readiness` → `plan` → `archive`) → `--json` CLI → Agent Skill.
- **2-minute self-hosted quickstart:** `docker compose up -d` + one-command seed script + sample `graduate` / `plan apply` / `archive` commands.
- **Supported-patterns & limitations table:** Exact supported AST shapes (`boolean_if`, `boolean_ternary`, `variant_ternary`), lexical-scope preservation, and `uncertain` / non-goal boundaries.
- **"Real Flagsmith v2.295.2 quirks handled" callout:** Host-scoped CLI auth, project feature + tags API fallbacks, and honest `srm_p_value: null` handling.
- **Track 4 Agent Skill live run & token count:** Measured live in [docs/live-skill-run.md](./live-skill-run.md) and documented with uncached input, cache-read input, and output tokens reported distinctly.

---

## 3. Canonical Demo Video Plan & Guardrails

> **Canonical demo plan:** See [docs/demo-plan.md](./demo-plan.md) for the exact, scene-by-scene ~3-minute video recording script, reset commands, and timing cues. The summary below provides high-level guardrails.

### Turn `SRM_UNKNOWN` into a Demo Highlight (Not a Surprise)
- Because Flagsmith `v2.295.2` sets the environment default to `100%` winner upon experiment completion (leaving `control` at `0%` expected share), `GET .../experiments/{id}/results/` emits `srm_p_value: null` while still returning valid variant counts and Bayesian inference (`lift`, `ci_low`, `ci_high`, `chance_to_win`).
- As a result, a completed experiment on a real self-hosted Flagsmith instance will naturally pause at `NEEDS_REVIEW` (`SRM_UNKNOWN` + any `ENV_DISAGREEMENT`) before `--ack SRM_UNKNOWN`.
- **Call this out on camera:** Explain *why* FlagGrad pauses instead of faking a green light—proving the engine reads and respects real Flagsmith output and forces explicit human acknowledgement (`--ack SRM_UNKNOWN`).

### Watch for `FLAGSMITH_DRIFT` During Live Takes
- `evidenceHash` hashes the Flagsmith-sourced evidence, and `POST .../results/refresh/` has a **5-minute throttle window**.
- **Rule for recording:** Between running `flaggrad graduate --out plan.json` and `flaggrad plan apply plan.json --approve <token>`, **do not** run `results/refresh/`, toggle flags in the Flagsmith UI, or re-run seed scripts against that feature/experiment—otherwise `plan apply` will faithfully refuse with exit `12` (`FLAGSMITH_DRIFT`).
- (If you *want* to show `FLAGSMITH_DRIFT` intentionally as an extra safety proof, keep it as a separate take after completing the happy path `DEM-3`.)

### Suggested Demo Video Beat Sheet (2–3 Minutes)
1. **Problem (0:00–0:30):** Stale flags rot after experiments end; blind AI flag-deletion tools ignore statistical validity, environment drift, and deployment order.
2. **Refusal Scenarios (0:30–1:15):**
   - `DEM-1`: Dev vs. Prod disagree (`weight: 50` vs `100`) → `graduate` exits `11` (`NEEDS_REVIEW`, `ENV_DISAGREEMENT`), `plan apply` refused.
   - `DEM-2`: Protected flag (`is_permanent: true`) → `graduate` exits `10` (`BLOCKED`), `archive` refused (`PROTECTED_FLAG`).
3. **Happy Path + `SRM_UNKNOWN` Highlight (1:15–2:15):**
   - Show live `srm_p_value: null` from Flagsmith `2.295.2` → explicit `--ack SRM_UNKNOWN,ENV_DISAGREEMENT` → `plan apply --approve <token>` rewrites code (preserving lexical scope) → tests pass → `archive` refused before commit/deploy → commit + `--confirm-deployed` → single mutating archive call.
4. **Non-Demo Repo + Track 4 Agent Skill (2:15–3:00):**
   - Run against a second, non-demo repository and show the Agent Skill hitting Checkpoint 1 & Checkpoint 2 with the measured run token count.
