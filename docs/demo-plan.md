# FlagGrad — Canonical Demo Video Script & Plan (Track 3 & Track 4)

**Target video length:** ~2:50–3:00 (Toggle Wars hackathon recommendation: 2–3 minutes max, 15 seconds problem)  
**Core thesis:** Contrast **honest refusal when evidence is missing, conflicting, or protected** vs. **evidence-backed code graduation, tests, commit, and post-deploy flag archival** — executed on an **independent sample repository** outside FlagGrad itself.

---

## 1. Pre-Recording Setup & Reset Checklist

Complete this off-camera before pressing record so zero API keys appear on screen and Flagsmith's `results/refresh/` throttle (`5` min) never triggers mid-take.

### A. Self-Hosted Flagsmith State (`http://localhost:8000`)

1. Ensure Flagsmith containers (`flagsmith-flagsmith-1`, `flagsmith_postgres`, `flagsmith-flagsmith-task-processor-1`) are running.
2. Build and run the seed script (more than 5 minutes before recording):
   ```bash
   cd /mnt/extra-maal/flagsmith-toggle/flaggrad
   npm run build
   npm run seed:demo
   ```
3. Source the printed exports (`FLAGSMITH_API_URL`, `FLAGSMITH_API_KEY_localhost_8000`, `FLAGSMITH_ORGANISATION`, `FLAGSMITH_PROJECT`, `FLAGSMITH_ENVIRONMENT`, `FLAGGRAD_DEV_ENV`, `FLAGGRAD_E2E_EXPERIMENT_ID`, `FLAGGRAD_PROTECTED_EXPERIMENT_ID`) in your recording shell cleanly and `clear` the terminal so credentials never appear on screen.
4. Ensure `checkout_v3` is **unarchived** before starting the take.

### B. Independent Sample Repository (`/tmp/flaggrad-live-demo-app`)

Generate a clean standalone TypeScript/React sample application using **Flagsmith's own "Run an Experiment" setup prompt** (so the code reflects Flagsmith's real generated SDK calls — `getExperimentFlag` / `useExperiment`, `trackExposureEvent`, and `trackEvent` — rather than a hand-crafted stub), and initialize a clean git repo outside `flaggrad`:

```bash
rm -rf /tmp/flaggrad-live-demo-app && mkdir -p /tmp/flaggrad-live-demo-app/src /tmp/flaggrad-live-demo-app/tests
cd /tmp/flaggrad-live-demo-app
git init -b main
```
*(Fallback reference snippet matching Flagsmith's official JS/TS experiment SDK shape if seeding offline without running an LLM prompt first:)*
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

// Keep sibling checkout_legacy and trackEvent untouched; preserve inline comments
export function renderCheckoutCta(flagsmith: FlagClient): string {
  const flag = flagsmith.getExperimentFlag("checkout_v3");
  flagsmith.trackExposureEvent("checkout_v3", { value: flag?.value });
  const label =
    flag?.value === "B"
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

test("renders B CTA", () => {
  const client = {
    getExperimentFlag: (k) =>
      k === "checkout_v3"
        ? { enabled: true, value: "B", variant: "B" }
        : { enabled: false, value: null, variant: null },
    trackExposureEvent: () => {},
    trackEvent: () => {},
    hasFeature: () => false,
  };
  assert.match(renderCheckoutCta(client), /Complete Express Checkout/);
});
EOF
git add -A && git commit -m "init: sample app with checkout_v3 experiment"
```

---

## 2. Fast 3-Minute Video Script & Beat Sheet

```
┌───────────────────────────────────────────────────────────────────────────┐
│ 0:00 - 0:15   Problem & One-Line Pitch                                    │
│ 0:15 - 0:40   Live Flagsmith Inspection & Honest SRM_UNKNOWN Explanation  │
│ 0:40 - 1:05   Two Safety Refusals (PROTECTED_FLAG & ENV_DISAGREEMENT)     │
│ 1:05 - 2:10   Main Graduation: Plan, Wrong-Token Refusal, Apply, & Tests  │
│ 2:10 - 2:35   Archive Safeguards & Honest Pre-Deploy Reference Checks     │
│ 2:35 - 2:55   Track 4 Agent Skill Checkpoints, Token Budgets, & Close     │
└───────────────────────────────────────────────────────────────────────────┘
```

### Beat 1: Problem & "Agent-Alone vs. Agent + FlagGrad" (`0:00 – 0:15`)
- **Visual:** Terminal showing `/tmp/flaggrad-live-demo-app` (using Flagsmith's official `getExperimentFlag` / `trackExposureEvent` / `trackEvent` experiment code) with Flagsmith UI (`http://localhost:8000`) visible in background.
- **Narration:**
  > "Asking any AI coding agent to delete an `if` branch takes 10 seconds—and ships a broken app when an experiment has Sample Ratio Mismatch, staging/prod drift, variation `key !== value`, or broken downstream callers. FlagGrad adds evidence gating, AST transformation, verification with atomic rollback, and pre-archive ref checks so agents only graduate winning behavior when the data backs it."

### Beat 2: Preflight, Candidate Triage & `SRM_UNKNOWN` (`0:15 – 0:40`)
- **Commands:**
  ```bash
  flaggrad doctor --json
  flaggrad candidates --environment "$FLAGSMITH_ENVIRONMENT" --json
  flaggrad experiment inspect "$FLAGGRAD_E2E_EXPERIMENT_ID" \
    --environment "$FLAGSMITH_ENVIRONMENT" --json
  ```
- **Point out on screen:**
  - `doctor` verifies Flagsmith API connectivity, git state, and CLI compatibility before mutating anything (`DOC-1`–`DOC-3`).
  - `candidates` surfaces ranked ready/review/blocked experiments across the environment (`CND-1`–`CND-3`), plus `experiment snapshot` preserves historical SRM p-values across Flagsmith completion (`SNP-1`–`SNP-3`).
  - Compact JSON response (`<= 1,500`-char `TOK-1` budget), completed status, verified sample sufficiency, freshness timestamp `asOf`, and honest `srm: "unknown"` (`srmPValue: null`).
- **Talking point:** Explain that when Flagsmith `v2.295.2` completes an experiment and rolls out 100% to the winner, `srm_p_value` is emitted as `null`. FlagGrad surfaces this honestly (or reads an earlier pre-completion snapshot) instead of fabricating a green checkmark.

### Beat 3: Two Safety Refusals (`0:40 – 1:05`)
- **Refusal 1: Protected Flag (`DEM-2`, exit `10`):**
  ```bash
  flaggrad graduate protected_checkout \
    --experiment "$FLAGGRAD_PROTECTED_EXPERIMENT_ID" \
    --environment "$FLAGSMITH_ENVIRONMENT" \
    --winner on \
    --ack PROTECTED_FLAG \
    --dry-run --json
  ```
  - Result: `exitCode: 10`, `decision: "BLOCKED"`, `PROTECTED_FLAG` (cannot be overridden by `--ack`).
  - *Talking point:* Note that FlagGrad also verifies feature identity (`EXPERIMENT_FLAG_MISMATCH`), refusing if an experiment for another feature is supplied.
- **Refusal 2: Dev/Prod Disagreement (`DEM-1`, exit `11`):**
  ```bash
  flaggrad graduate checkout_v3 \
    --experiment "$FLAGGRAD_E2E_EXPERIMENT_ID" \
    --environment "$FLAGSMITH_ENVIRONMENT" \
    --environments "$FLAGSMITH_ENVIRONMENT,$FLAGGRAD_DEV_ENV" \
    --winner B \
    --dry-run --json
  ```
  - Result: `exitCode: 11`, `decision: "NEEDS_REVIEW"` (`ENV_DISAGREEMENT` + `SRM_UNKNOWN`).
  - *Talking point:* Flagsmith staging is still split 50/50 while production is on B. FlagGrad stops the engineer before modifying code.

### Beat 4: Main Graduation Workflow (`1:05 – 2:10`)
1. **Acknowledge review items & generate plan (with `--winner rollout`):**
   ```bash
   flaggrad graduate checkout_v3 \
     --experiment "$FLAGGRAD_E2E_EXPERIMENT_ID" \
     --environment "$FLAGSMITH_ENVIRONMENT" \
     --environments "$FLAGSMITH_ENVIRONMENT,$FLAGGRAD_DEV_ENV" \
     --winner rollout \
     --ack ENV_DISAGREEMENT,SRM_UNKNOWN \
     --out graduation-plan.json --json
   flaggrad plan report graduation-plan.json --html /tmp/graduation-report.html --json
   ```
   Show the generated v2 plan (separation of `winner.key` vs. `winner.value` via `--winner rollout`, redacted `environmentId`, and 12-char approval token) plus the self-contained HTML decision report (`RPT-1`–`RPT-4`).
2. **Prove tamper/approval safeguard (`exit 14`):**
   ```bash
   flaggrad plan apply graduation-plan.json --approve wrongtoken12 --json
   ```
   Show `APPROVAL_MISMATCH` (`exit 14`) — zero disk modifications.
3. **Apply with verification & atomic rollback check (`DEM-7`):**
   Note that `flaggrad plan apply` ignores untracked `.flaggrad/` snapshots and the `graduation-plan.json` file being applied, so the standard CLI/Skill flow works directly inside the repository without `REPO_DIRTY`:
   ```bash
   flaggrad plan apply graduation-plan.json --approve "<emitted-12-char-token>" --verify "npm test" --json
   git diff src/checkout.ts
   ```
   Highlight the AST transformation on Flagsmith's official Experiment SDK code:
   - `const flag = flagsmith.getExperimentFlag("checkout_v3")` binding and `trackExposureEvent("checkout_v3", ...)` removed cleanly.
   - Winning variant copy `"Complete Express Checkout"` survived cleanly (preserving `// winning treatment copy`).
   - Conversion analytics `flagsmith.trackEvent("checkout_completed", 1)` untouched and listed in `plan.conversionEvents`.
   - Sibling flag `checkout_legacy` untouched, and `--verify "npm test"` passed (or atomically restored all files on failure).

### Beat 5: Archive Safeguards & Honest Pre-Deploy Check (`2:10 – 2:35`)
1. **Pre-deployment dry-run check BEFORE committing:**
   ```bash
   flaggrad archive checkout_v3 --ref main --dry-run --json
   ```
   - Result: `exitCode: 13`, `error.code: "REFERENCES_REMAIN"`.
   - *Key architectural point:* FlagGrad scans the committed git tree at `--ref main`, not just uncommitted working-tree edits. The user doesn't have to falsely attest `--confirm-deployed` to check whether code references remain!
2. **Update test, commit to `main`, and verify deployment attestation:**
   ```bash
   # Update test to match graduated function and commit to main
   cat > tests/checkout.test.mjs <<'EOF'
   import test from "node:test";
   import assert from "node:assert/strict";
   import { renderCheckoutCta } from "../src/checkout.ts";

   test("renders graduated CTA", () => {
     assert.match(renderCheckoutCta({ getValue: () => "", hasFeature: () => false }), /Complete Express Checkout/);
   });
   EOF
   git add -A && git commit -m "feat: graduate checkout_v3 winner B"

   # Dry-run with references cleared requires deployment confirmation
   flaggrad archive checkout_v3 --ref main --dry-run --json           # exit 13 (DEPLOY_NOT_CONFIRMED)

   # Explicit human attestation of live deployment:
   flaggrad archive checkout_v3 --ref main --confirm-deployed --json   # exit 0 (archived: true)
   ```
   - *Talking point:* Explain that FlagGrad cannot independently probe live production runtimes—`--confirm-deployed` is an explicit human attestation required before archiving the flag in Flagsmith (the reversible lifecycle step before permanent deletion).

### Beat 6: Track 4 Agent Skill & Close (`2:35 – 2:55`)
- **Visual:** Show `skills/flaggrad-graduate/SKILL.md` alongside the live transcript in `docs/live-skill-run.md`.
- **Highlights:**
  - Compact skill definition (`62` lines, `3,078` chars / `~770` est. tokens — includes Step 0 `doctor` preflight and `experiment snapshot`).
  - All operations route through `flaggrad --json` (zero direct `flagsmith feature update` calls).
  - Two mandatory human-in-the-loop checkpoints: **Checkpoint 1** (approval before `plan apply --verify`) and **Checkpoint 2** (deployment confirmation before `archive --confirm-deployed`).
- **Close:** Display the pre-run gate overlay (`Summary: 166 requirements | PASS=141 FAIL=0 BACKLOG=25 (with E2E)` from `FLAGGRAD_REQUIRE_CAPTURED=1 npm run gate`) and project URL (`https://github.com/nikhil-r0/flaggrad`).
