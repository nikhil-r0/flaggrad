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

### Priority 2: Build Out `README.md` (What Judges Actually Read)
Judges rarely read a 350-line `spec.md`—they evaluate from the **demo video**, **`README.md`**, and **whether they can run it locally**. Before submission, expand [README.md](../README.md) beyond a link index to include:
- **One-line pitch & core boundary:** FlagGrad does *not* pick winners; Flagsmith provides the evidence, humans pick the winner, and FlagGrad verifies safe code graduation.
- **Architecture flow diagram:** Official `flagsmith` CLI v2+ + `GitRepo` → Pure Core (`scanner` → `codemod` → `readiness` → `plan` → `archive`) → `--json` CLI → Agent Skill.
- **2-minute self-hosted quickstart:** `docker compose up -d` + one-command seed script + sample `graduate` / `plan apply` / `archive` commands.
- **Supported-patterns & limitations table:** Exact supported AST shapes (`boolean_if`, `boolean_ternary`, `variant_ternary`), lexical-scope preservation, and `uncertain` / non-goal boundaries.
- **"Real Flagsmith v2.295.2 quirks handled" callout:** Explicitly highlight:
  - Host-scoped CLI auth (`FLAGSMITH_API_KEY_<host>_<port>`).
  - Combining `flagsmith flag get` + raw project feature/tags APIs because `feature get` strips `tags` and `is_archived`.
  - Handling `srm_p_value: null` post-rollout as `SRM_UNKNOWN` (`NEEDS_REVIEW`) instead of faking a green pass.

### Priority 3: Track 4 Agent Skill Live Run & Token Count
- Run `skills/flaggrad-graduate/SKILL.md` live against the self-hosted Flagsmith instance and a real sample repo:
  1. Inspect experiment + `graduate --dry-run`.
  2. Hit **Checkpoint 1** (show plan files, reasons, unverified assumptions) and **stop for user approval**.
  3. Apply with `--approve <token>`, run tests, and stop at **Checkpoint 2** (confirm deployment before archival).
  4. Run `archive --dry-run` → `archive --confirm-deployed` once deployed on `--ref`.
- Record and display the **actual token count** of the live Agent Skill run (per §16 item 4 and `TOK-1` / `SKL-4`).

---

## 3. Demo Recording Guardrails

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
