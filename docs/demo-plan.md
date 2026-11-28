# FlagGrad — Canonical Demo Video Script & Plan (Track 3 & Track 4)

**Target video length:** ~2:45–2:55 (Toggle Wars guideline: 2–3 minutes max, 15s problem, Flagsmith UI visible, working product front and center)  
**Core thesis:** Contrast **"Agent-Alone" vs. "Agent + FlagGrad"** — showing honest refusal when evidence is protected or drifting, `key !== value` resolution on Flagsmith's official Experiment SDK (`getExperimentFlag`, `trackExposureEvent`, `trackEvent`), atomic `--verify` rollback on test failure (`exit 15`), HTML audit report, and post-deploy archival.

---

## 1. Pre-Recording Setup & Reset Checklist

Complete this off-camera before pressing record so zero API keys appear on screen, terminal font is large/readable, and Flagsmith's `results/refresh/` throttle (`5` min) never triggers mid-take.

### A. Self-Hosted Flagsmith State (`http://localhost:8000`)

1. Ensure Flagsmith containers (`flagsmith-flagsmith-1`, `flagsmith_postgres`, `flagsmith-flagsmith-task-processor-1`) are running.
2. Build and run the seed script (more than 5 minutes before recording):
   ```bash
   cd /mnt/extra-maal/flagsmith-toggle/flaggrad
   npm run build
   npm run seed:demo
   ```
3. Source the printed exports (`FLAGSMITH_API_URL`, `FLAGSMITH_API_KEY_localhost_8000`, `FLAGSMITH_ORGANISATION`, `FLAGSMITH_PROJECT`, `FLAGSMITH_ENVIRONMENT`, `FLAGGRAD_DEV_ENV`, `FLAGGRAD_E2E_EXPERIMENT_ID`, `FLAGGRAD_PROTECTED_EXPERIMENT_ID`, `FLAGGRAD_KEY_DIFF_EXPERIMENT_ID`), then `clear` the terminal so credentials never appear on screen.
4. Keep browser tabs open side-by-side:
   - Tab 1: Flagsmith UI (`http://localhost:8000`) showing project features (`protected_checkout` with `permanent` tag, `checkout_key_diff` active with `variant_express` → `"Express CTA"`).
   - Tab 2: Blank tab ready to open `file:///tmp/graduation-report.html`.
5. Ensure `checkout_key_diff` is **unarchived** before starting the take, bump terminal font size (`16–18pt`), and use `jq -C .` (pretty colored JSON) for readable CLI envelopes.

### B. Independent Sample Repository (`/tmp/flaggrad-live-demo-app`)

Generate a clean standalone TypeScript/React sample application using **Flagsmith's own "Run an Experiment" setup prompt** on a fresh app (so the code reflects Flagsmith's real generated SDK calls — `getExperimentFlag` / `useExperiment`, `trackExposureEvent`, and `trackEvent` — rather than a hand-written fixture), and initialize a clean git repo outside `flaggrad`:

```bash
rm -rf /tmp/flaggrad-live-demo-app && mkdir -p /tmp/flaggrad-live-demo-app/src /tmp/flaggrad-live-demo-app/tests
cd /tmp/flaggrad-live-demo-app
git init -b main
```

*(Reference target layout matching Flagsmith's official JS/TS experiment SDK calls if setting up or resetting `/tmp/flaggrad-live-demo-app`:)*

```bash
cat > package.json <<'EOF'
{
  "name": "checkout-web-demo",
  "type": "module",
  "scripts": { "test": "node --test tests/*.mjs" }
}
EOF
cat > src/checkout.ts <<'EOF'
export interface ExperimentFlag {
  enabled: boolean;
  value: string | null;
  variant?: string | null;
}

export interface FlagClient {
  getExperimentFlag(key: string): ExperimentFlag;
  trackExposureEvent(key: string, opts?: Record<string, unknown>): void;
  trackEvent(eventName: string, value?: number): void;
  hasFeature(key: string): boolean;
}

// Note: variation key is "variant_express", runtime served value is "Express CTA"
// Keep sibling checkout_legacy and trackEvent untouched; preserve inline comments
export function renderCheckoutCta(flagsmith: FlagClient): string {
  const flag = flagsmith.getExperimentFlag("checkout_key_diff");
  flagsmith.trackExposureEvent("checkout_key_diff", { value: flag?.value });
  const label =
    flag?.value === "Express CTA"
      ? "Complete Express Checkout" // winning treatment copy
      : "Continue to Payment";
  flagsmith.trackEvent("checkout_completed", 1);
  return flagsmith.hasFeature("checkout_legacy") ? `[legacy] ${label}` : label;
}
EOF
cat > tests/checkout.test.mjs <<'EOF'
import test from "node:test";
import assert from "node:assert/strict";
import { renderCheckoutCta } from "../src/checkout.ts";

test("renders Express CTA", () => {
  const client = {
    getExperimentFlag: (k) =>
      k === "checkout_key_diff"
        ? { enabled: true, value: "Express CTA", variant: "variant_express" }
        : { enabled: false, value: null, variant: null },
    trackExposureEvent: () => {},
    trackEvent: () => {},
    hasFeature: () => false,
  };
  assert.match(renderCheckoutCta(client), /Complete Express Checkout/);
});
EOF
git add -A && git commit -m "init: official experiment SDK sample app"
```

---

## 2. Fast ~2:50 Video Script & Beat Sheet

> **Pacing tip:** Define a tiny step helper or shell aliases off-camera (or run each command cleanly via a small echoed runner) and pipe JSON responses to `jq -C .` so there is zero dead typing air and judges can immediately read `BLOCKED`, `NEEDS_REVIEW`, `SRM_UNKNOWN`, and `VERIFY_FAILED` at YouTube resolution.

```text
┌─────────────────────────────────────────────────────────────────────────────┐
│ 0:00 - 0:15   Flagsmith UI + "Agent-Alone vs. Agent + FlagGrad" Problem     │
│ 0:15 - 0:40   Preflight (doctor), Candidate Triage & Honest SRM_UNKNOWN     │
│ 0:40 - 1:05   Two Safety Refusals (PROTECTED_FLAG & ENV_DISAGREEMENT)       │
│ 1:05 - 2:05   Plan (--winner rollout key!=value), HTML Report & DEM-7 Rollback│
│ 2:05 - 2:35   Pre-Deploy Refusal, Commit, Archive & Live Flagsmith Refresh  │
│ 2:35 - 2:55   Track 4 Agent Skill Checkpoints, Budgets & Close              │
└─────────────────────────────────────────────────────────────────────────────┘
```

### Beat 1: Flagsmith UI & "Agent-Alone vs. Agent + FlagGrad" (`0:00 – 0:15`)
- **Visual:** 5 seconds on Flagsmith UI (`http://localhost:8000`) showing `checkout_key_diff` (`variant_express` → `"Express CTA"`, completed experiment) and `protected_checkout` (`permanent` tag), then switch to terminal in `/tmp/flaggrad-live-demo-app` showing `src/checkout.ts`.
- **Narration:**
  > "Asking an AI agent to delete an `if` branch takes ten seconds—and silently breaks production when an experiment has Sample Ratio Mismatch, staging/prod drift, a variation whose `key` differs from its `value`, or failing downstream callers. FlagGrad gates code graduation on real Flagsmith evidence, proves the edit against your tests with automatic rollback, and refuses to archive the flag until references are gone and deployed."

### Beat 2: Preflight, Candidate Triage & `SRM_UNKNOWN` (`0:15 – 0:40`)
- **Commands:**
  ```bash
  flaggrad doctor --json | jq -C .
  flaggrad candidates --environment "$FLAGSMITH_ENVIRONMENT" --json | jq -C .
  flaggrad experiment inspect "$FLAGGRAD_KEY_DIFF_EXPERIMENT_ID" \
    --environment "$FLAGSMITH_ENVIRONMENT" --json | jq -C .
  ```
- **Point out on screen:**
  - `doctor` validates CLI v2+, host-scoped auth without leaking secret values, API reachability, git state, and Experimentation warehouse connection (`DOC-5`).
  - `candidates` ranks completed experiments in the environment against codebase references (`CND-1`).
  - `experiment inspect` returns a compact payload (`<= 1,500`-char `TOK-1` budget) with verified sample sufficiency, freshness `asOf`, and `srm: "unknown"` (`srmPValue: null` — Flagsmith `v2.295.2` resets `srm_p_value` to `null` once completion rolls out 100% unless captured earlier via `experiment snapshot`).

### Beat 3: Two Safety Refusals (`0:40 – 1:05`)
- **Refusal 1 — Protected Flag (`DEM-2`, exit `10`):**
  ```bash
  flaggrad graduate protected_checkout \
    --experiment "$FLAGGRAD_PROTECTED_EXPERIMENT_ID" \
    --environment "$FLAGSMITH_ENVIRONMENT" \
    --winner on --ack PROTECTED_FLAG --dry-run --json | jq -C .
  ```
  - Result: `exitCode: 10`, `decision: "BLOCKED"`, `PROTECTED_FLAG` (cannot be bypassed with `--ack`). Note that `EXPERIMENT_FLAG_MISMATCH` also blocks mismatched experiment IDs.
- **Refusal 2 — Dev/Prod Disagreement (`DEM-1`, exit `11`):**
  ```bash
  flaggrad graduate checkout_key_diff \
    --experiment "$FLAGGRAD_KEY_DIFF_EXPERIMENT_ID" \
    --environment "$FLAGSMITH_ENVIRONMENT" \
    --environments "$FLAGSMITH_ENVIRONMENT,$FLAGGRAD_DEV_ENV" \
    --winner rollout --dry-run --json | jq -C .
  ```
  - Result: `exitCode: 11`, `decision: "NEEDS_REVIEW"` (`ENV_DISAGREEMENT` + `SRM_UNKNOWN` + `RESULTS_NOT_FINAL`). Staging is still split 50/50 while Production rolled out `"Express CTA"`.

### Beat 4: Plan (`key !== value`), HTML Report & `DEM-7` Rollback (`1:05 – 2:05`)
1. **Generate signed v2 plan (`--winner rollout`) & HTML report:**
   ```bash
   flaggrad graduate checkout_key_diff \
     --experiment "$FLAGGRAD_KEY_DIFF_EXPERIMENT_ID" \
     --environment "$FLAGSMITH_ENVIRONMENT" \
     --environments "$FLAGSMITH_ENVIRONMENT,$FLAGGRAD_DEV_ENV" \
     --winner rollout \
     --ack ENV_DISAGREEMENT,SRM_UNKNOWN,RESULTS_NOT_FINAL \
     --out graduation-plan.json --json | jq -C .
   flaggrad plan report graduation-plan.json --html /tmp/graduation-report.html --json | jq -C .
   ```
   - Point out `plan.conversionEvents` listing preserved `trackEvent("checkout_completed")` alongside `winner: { key: "variant_express", value: "Express CTA" }` (`key !== value`) and the 12-char `token`.
   - **Visual (`~5s`):** Open `file:///tmp/graduation-report.html` in Browser Tab 2 and scroll briefly over the evidence table, unverified assumptions, and diff preview.
2. **Prove atomic rollback on verify failure (`DEM-7`, exit `15`):**
   ```bash
   flaggrad plan apply graduation-plan.json --approve "<emitted-token>" \
     --verify "node -e process.exit(1)" --json | jq -C .
   git status --short src/checkout.ts
   ```
   - Result: `exitCode: 15`, `VERIFY_FAILED` — FlagGrad applied the codemod, ran verification in a sanitized environment (no `FLAGSMITH_*` keys leaked), failed, and **atomically restored `src/checkout.ts` byte-for-byte**.
3. **Apply with passing verification & inspect diff:**
   ```bash
   flaggrad plan apply graduation-plan.json --approve "<emitted-token>" --verify "npm test" --json | jq -C .
   git diff src/checkout.ts
   ```
   - Highlight the AST rewrite:
     - `const flag = flagsmith.getExperimentFlag("checkout_key_diff")` and `trackExposureEvent("checkout_key_diff", ...)` removed cleanly.
     - Winning `"Complete Express Checkout"` branch and comment kept.
     - Conversion `flagsmith.trackEvent("checkout_completed", 1)` and sibling `checkout_legacy` left untouched.
     - Note that untracked `graduation-plan.json` and `.flaggrad/` do **not** trip `REPO_DIRTY`.

### Beat 5: Archive Safeguards, Honest Pre-Deploy Check & Flagsmith UI (`2:05 – 2:35`)
1. **Pre-commit dry-run archive check:**
   ```bash
   flaggrad archive checkout_key_diff --ref main --dry-run --json | jq -C .
   ```
   - Result: `exitCode: 13`, `REFERENCES_REMAIN` — proves FlagGrad inspects the committed `--ref main` tree, not uncommitted edits.
2. **Update test (keeping `trackEvent` stub!), commit to `main`, and archive:**
   ```bash
   cat > tests/checkout.test.mjs <<'EOF'
   import test from "node:test";
   import assert from "node:assert/strict";
   import { renderCheckoutCta } from "../src/checkout.ts";

   test("renders graduated CTA", () => {
     const client = { trackEvent: () => {}, hasFeature: () => false };
     assert.match(renderCheckoutCta(client), /Complete Express Checkout/);
   });
   EOF
   git add src/checkout.ts tests/checkout.test.mjs && git commit -m "feat: graduate checkout_key_diff variant_express"

   flaggrad archive checkout_key_diff --ref main --dry-run --json | jq -C .          # exit 13 (DEPLOY_NOT_CONFIRMED)
   flaggrad archive checkout_key_diff --ref main --confirm-deployed --json | jq -C .  # exit 0 (archived: true)
   ```
- **Visual (`~5s`):** Switch back to Flagsmith UI (`http://localhost:8000`) and refresh to show `checkout_key_diff` marked **Archived** (the reversible safety step before permanent deletion).

### Beat 6: Track 4 Agent Skill & Close (`2:35 – 2:55`)
- **Visual:** Show `skills/flaggrad-graduate/SKILL.md` (`62` lines, `3,078` chars / `770` est. tokens) beside `docs/verification-and-live-run.md`.
- **Highlights:**
  - Step 0 runs `flaggrad doctor --json`; every step routes through `flaggrad --json` (zero direct `flagsmith feature update` calls).
  - Two mandatory human checkpoints: **Checkpoint 1** (approval before `plan apply --verify`) and **Checkpoint 2** (deployment confirmation before `archive --confirm-deployed`).
- **Close:** Overlay gate result (`Summary: 166 requirements | PASS=141 FAIL=0 BACKLOG=25 (with E2E)` from `FLAGGRAD_REQUIRE_CAPTURED=1 npm run gate`, plus `129 passed | 25 todo` unit/integration tests and `5/5` live E2E) and repo URL (`https://github.com/nikhil-r0/flaggrad`).
