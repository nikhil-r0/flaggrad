# FlagGrad — Detailed Demo Plan (Track 3 & Track 4)

**Target video length:** ~4 minutes (`3:45–4:15`)  
**Core thesis:** Contrast **refusal when evidence is missing/incomplete** vs. **evidence-backed code graduation, tests, commit, and post-deploy flag archival** — culminating in an **independent target repository** (not the FlagGrad repo itself).

---

## 1. Pre-Recording Setup & Reset Checklist

Complete this off-camera before pressing record so zero API keys appear on screen and Flagsmith's `results/refresh/` throttle (`5` min) never triggers mid-take.

### A. Self-Hosted Flagsmith State (`http://localhost:8000`)

1. Ensure Flagsmith containers (`flagsmith-flagsmith-1`, `flagsmith_postgres`, `flagsmith-flagsmith-task-processor-1`) are up and healthy.
2. Seed / reset the demo project once (more than 5 minutes before recording):
   ```bash
   cd /mnt/extra-maal/flagsmith-toggle/flaggrad
   npm run build
   npm run seed:demo
   ```
3. Source the printed exports (`FLAGSMITH_API_URL`, `FLAGSMITH_API_KEY_localhost_8000`, `FLAGSMITH_ORGANISATION`, `FLAGSMITH_PROJECT`, `FLAGSMITH_ENVIRONMENT`, `FLAGGRAD_DEV_ENV`, `FLAGGRAD_E2E_EXPERIMENT_ID`) in your recording shell cleanly and `clear` the terminal so the Master API key is never visible on screen.
4. Confirm `checkout_v3` is **unarchived** before starting the take (if an earlier take archived `checkout_v3`, unarchive it via UI or seed a fresh feature/experiment so `archive` mutates cleanly during Scene 5).

### B. External Target Repository (`/tmp/flaggrad-live-demo-app`)

Create a standalone TypeScript repository outside `flaggrad` so judges see a real migration on an external codebase:

```bash
rm -rf /tmp/flaggrad-live-demo-app && mkdir -p /tmp/flaggrad-live-demo-app/src /tmp/flaggrad-live-demo-app/tests
cd /tmp/flaggrad-live-demo-app
git init -b main
cat > package.json <<'EOF'
{
  "name": "checkout-web-demo",
  "type": "module",
  "scripts": { "test": "node --test tests/*.mjs" }
}
EOF
cat > src/checkout.ts <<'EOF'
export interface FlagClient {
  getValue(key: string): string;
  hasFeature(key: string): boolean;
}

// Keep sibling checkout_legacy untouched; preserve inline comments
export function renderCheckoutCta(flagsmith: FlagClient): string {
  const label =
    flagsmith.getValue("checkout_v3") === "B"
      ? "Complete Express Checkout" // winning treatment copy
      : "Continue to Payment";
  return flagsmith.hasFeature("checkout_legacy") ? `[legacy] ${label}` : label;
}
EOF
cat > tests/checkout.test.mjs <<'EOF'
import test from "node:test";
import assert from "node:assert/strict";
import { renderCheckoutCta } from "../src/checkout.ts";

test("renders B CTA", () => {
  const client = {
    getValue: (k) => (k === "checkout_v3" ? "B" : ""),
    hasFeature: () => false,
  };
  assert.match(renderCheckoutCta(client), /Complete Express Checkout/);
});
EOF
git add -A && git commit -m "init: external demo app with checkout_v3 experiment"
```

---

## 2. Scene-by-Scene Script & Timing

### Intro & Architecture Hook (`0:00 – 0:30`)
- **Visual:** Show `README.md` architecture box (`Pure Core` <- `FlagsmithCli` / `GitRepo`) alongside `http://localhost:8000` dashboard open on experiment `checkout_v3`.
- **Narration:**
  > "AI coding agents can delete `if` statements all day—but deleting an experiment flag without checking statistical validity, segment overrides, protected tags, or deployment status breaks production. FlagGrad sits in between: it retrieves real Flagsmith evidence, proves readiness or refuses cleanly, applies deterministic AST edits behind a SHA-256 approval plan, and only archives a flag after the change is committed and deployed."

### Scene 1 — Live Flagsmith `v2.295.2` Inspection (`0:30 – 1:05`)
- **Command (inside `/tmp/flaggrad-live-demo-app`):**
  ```bash
  flaggrad experiment inspect "$FLAGGRAD_E2E_EXPERIMENT_ID" \
    --environment "$FLAGSMITH_ENVIRONMENT" --json
  ```
- **Point out on screen:**
  - Compact JSON payload (`~411` chars, under the `1,500`-char `TOK-1` budget).
  - Real Flagsmith `v2.295.2` output: `status: "completed"`, `sample: "sufficient"`, `asOf` freshness timestamp, and `srm: "unknown"` (`srmPValue: null`).
- **Key talking point:** Explain that self-hosted Flagsmith `v2.295.2` resets `srm_p_value` to `null` once an experiment completes at 100% rollout—FlagGrad surfaces that honestly instead of fabricating a green checkmark.

### Scene 2 — Refusal Contrast Part A: `BLOCKED` Protected Flag (`1:05 – 1:35`)
- **Command (`DEM-2`, exit `10`):**
  ```bash
  # Even with --ack attempts, BLOCKED reasons cannot be bypassed
  flaggrad graduate protected_checkout \
    --experiment "$FLAGGRAD_E2E_EXPERIMENT_ID" \
    --environment "$FLAGSMITH_ENVIRONMENT" \
    --winner B \
    --ack PROTECTED_FLAG \
    --dry-run --json
  ```
- **Point out on screen:**
  - `exitCode: 10`, `decision: "BLOCKED"`, `reasons: [{ code: "PROTECTED_FLAG", severity: "block", acknowledged: false }]`, no `plan` emitted.
  - Mention real integration detail: `flagsmith feature get` strips `tags` and `is_archived`, so FlagGrad fetches project features + tags directly (and fails closed as `PROTECTED_FLAG` if tag metadata is unreadable).

### Scene 3 — Refusal Contrast Part B: `NEEDS_REVIEW` Pause (`1:35 – 2:10`)
- **Command (`DEM-1`, exit `11`):**
  ```bash
  flaggrad graduate checkout_v3 \
    --experiment "$FLAGGRAD_E2E_EXPERIMENT_ID" \
    --environment "$FLAGSMITH_ENVIRONMENT" \
    --environments "$FLAGSMITH_ENVIRONMENT,$FLAGGRAD_DEV_ENV" \
    --winner B \
    --dry-run --json
  ```
- **Point out on screen:**
  - `exitCode: 11`, `decision: "NEEDS_REVIEW"`.
  - Two explicit review items:
    1. `ENV_DISAGREEMENT` (`development` is still split `50/50` while `production` rolled out 100% `B`).
    2. `SRM_UNKNOWN` (`srm_p_value: null` post-rollout).
  - `affectedTests: ["tests/checkout.test.mjs"]` is listed rather than mutated automatically.

### Scene 4 — Plan, Tamper/Approval Check & Deterministic Apply (`2:10 – 2:55`)
1. **Acknowledge & write signed plan:**
   ```bash
   flaggrad graduate checkout_v3 \
     --experiment "$FLAGGRAD_E2E_EXPERIMENT_ID" \
     --environment "$FLAGSMITH_ENVIRONMENT" \
     --environments "$FLAGSMITH_ENVIRONMENT,$FLAGGRAD_DEV_ENV" \
     --winner B \
     --ack ENV_DISAGREEMENT,SRM_UNKNOWN \
     --out graduation-plan.json --include-diff --json
   ```
   Copy the emitted 12-char `plan.token`.
2. **Prove approval & drift guard (`exit 14`):**
   ```bash
   flaggrad plan apply graduation-plan.json --approve wrongtoken12 --json
   ```
   Show `APPROVAL_MISMATCH` (`exit 14`) — zero files touched on disk.
3. **Apply cleanly (`exit 0`), inspect diff, test & commit:**
   ```bash
   flaggrad plan apply graduation-plan.json --approve "<token>" --json
   git diff src/checkout.ts
   npm test
   ```
   Highlight in `git diff`:
   - `flagsmith.getValue("checkout_v3") === "B" ? ... : ...` simplified cleanly to `"Complete Express Checkout"`.
   - Inline comment `// winning treatment copy` preserved.
   - Sibling flag `checkout_legacy` completely untouched.
   - `tests/checkout.test.mjs` untouched (explicit human/agent responsibility).

### Scene 5 — Ref-Verified Zero-Ref Check & Post-Deploy Archive (`2:55 – 3:35`)
1. **Show `archive` inspects committed `--ref main`, not uncommitted edits (`ARC-2` & `ARC-7`, exit `13`):**
   - Before committing updated `src/checkout.ts` / `tests/checkout.test.mjs`, run:
     ```bash
     flaggrad archive checkout_v3 --ref main --confirm-deployed --json
     ```
     Exits `13` with `REFERENCES_REMAIN` because `main` still contains `checkout_v3` even though the working tree has changed.
2. **Update test, commit both files cleanly to `main`, verify dry-run vs live archive:**
   ```bash
   # Replace stale checkout_v3 mock in tests/checkout.test.mjs & commit
   git add src/checkout.ts tests/checkout.test.mjs
   git commit -m "feat: graduate checkout_v3 winner B"

   flaggrad archive checkout_v3 --ref main --dry-run --json      # exit 13 (DEPLOY_NOT_CONFIRMED)
   flaggrad archive checkout_v3 --ref main --confirm-deployed --json  # exit 0 (archived: true)
   ```
   Show the returned `scopeNote`: verifies the exact `main@<sha>` commit and explicitly states other repositories and runtime clients were not verified.

### Scene 6 — Track 4 Agent Skill (`3:35 – 4:05`)
- **Visual:** Show `skills/flaggrad-graduate/SKILL.md` (`52` lines, `578` est. tokens) alongside the recorded live transcript in `docs/live-skill-run.md` (or run an agent prompt in an isolated repo).
- **Point out on screen:**
  - All Flagsmith operations route exclusively through `flaggrad --json` (`~762` est. tokens total across all 6 workflow commands; never raw `flagsmith feature update`).
  - Agent stops cleanly at **Checkpoint 1** (user approval before `plan apply`) and **Checkpoint 2** (deployment confirmation before `archive --confirm-deployed`).

### Outro — Full Verification Gate (`4:05 – 4:15`)
- **Command (inside `flaggrad`):**
  ```bash
  FLAGGRAD_REQUIRE_CAPTURED=1 npm run gate
  npm run status -- --e2e --strict
  ```
- Show final status line (`104 requirements | PASS=101 FAIL=0 BACKLOG=3 (with E2E)`), 12 captured live Flagsmith fixtures, property/differential `vm`/symlink security tests, and one-command `npm run seed:demo` reproducibility.
