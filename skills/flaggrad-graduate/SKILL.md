---
name: flaggrad-graduate
description: Graduate a completed Flagsmith experiment into permanent code using the flaggrad CLI with evidence checks, human approval checkpoints, and post-deploy archival.
---

# FlagGrad Experiment Graduation Skill

Graduate a winning Flagsmith experiment safely. **All Flagsmith reads and writes must go through `flaggrad --json`.** Never invoke `flagsmith feature update` directly.

## Workflow

1. **Inspect the experiment**
   ```bash
   flaggrad experiment inspect <experimentId> --environment <envKey> --json
   ```

2. **Dry-run readiness & codemod scan**
   ```bash
   flaggrad graduate <flag> --experiment <experimentId> --environment <envKey> --winner <on|off|control|VARIANT_KEY> --dry-run --json
   ```
   - If `decision === "BLOCKED"`, stop immediately and explain the blocking reasons and `notes`.
   - If `decision === "NEEDS_REVIEW"`, present every review `reasons[].code` and `details`, and ask the user which codes to acknowledge (`--ack`).

3. **Checkpoint 1: Review the plan (ASK USER BEFORE APPLYING)**
   Generate the deterministic plan file:
   ```bash
   flaggrad graduate <flag> --experiment <experimentId> --environment <envKey> --winner <on|off|control|VARIANT_KEY> --ack <CODE,CODE> --out graduation-plan.json --json
   ```
   Show the user:
   - Target files and affected test files (`plan.files`, `plan.affectedTests`)
   - Acknowledged reasons (`reasons`) and unverified assumptions (`notes`)
   - Exact approval token (`plan.token`)

   **Ask the user for explicit approval before applying.** Do not run `plan apply` until the user approves.

4. **Apply the approved plan & verify tests**
   ```bash
   flaggrad plan apply graduation-plan.json --approve <token> --json
   ```
   Run the project's test suite and open a PR for human merge and deployment.

5. **Checkpoint 2: Confirm deployment before archive (ASK USER BEFORE ARCHIVING)**
   Wait until the PR is merged, deployed, and live in production. **Ask the user to confirm deployment** before running archival.

   First verify zero code/test references on the deployed git ref:
   ```bash
   flaggrad archive <flag> --ref <ref> --dry-run --json
   ```
   Only after explicit user confirmation of deployment:
   ```bash
   flaggrad archive <flag> --ref <ref> --confirm-deployed --json
   ```
