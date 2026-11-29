---
name: flaggrad-graduate
description: Graduate a completed Flagsmith experiment into permanent code using the flaggrad CLI with environment health checks, human approval checkpoints, test verification, and post-deploy archival.
---

# FlagGrad Experiment Graduation Skill

Graduate a winning Flagsmith experiment safely.

**Division of labor (orchestration & human checkpoints only):**
- **Never** manually read or edit target source files to remove flag branches, **never** parse raw Flagsmith API payloads yourself, and **never** invoke `flagsmith feature update` directly.
- Route all Flagsmith evidence checks, AST rewrites, `--verify` test runs, and archive checks through `flaggrad --json`. Ordinary local dev commands (`git`, test runners) may run locally; only inspect a file directly if `flaggrad` reports `UNCERTAIN_REFERENCES` or a test file in `plan.affectedTests` needs manual updates after applying a plan.

## Workflow

0. **Verify setup with doctor (STOP IF ANY CHECK FAILS)**
   ```bash
   flaggrad doctor --json
   ```
   - If any check reports `fail` (`exitCode === 16`), **stop immediately** and report the failing check and `hint` before proceeding.

1. **Inspect the experiment (and capture SRM snapshot before completion if still running)**
   ```bash
   flaggrad experiment inspect <experimentId> --environment <envKey> --json
   ```
   - If the experiment is still running or SRM is available before completion:
   ```bash
   flaggrad experiment snapshot <experimentId> --environment <envKey> --json
   ```

2. **Dry-run readiness & codemod scan**
   ```bash
   flaggrad graduate <flag> --experiment <experimentId> --environment <envKey> --winner <on|off|control|rollout|VARIANT_KEY> --dry-run --json
   ```
   - If `decision === "BLOCKED"`, stop immediately and explain the blocking reasons and `notes`.
   - If `decision === "NEEDS_REVIEW"`, present every review `reasons[].code` and `details`, and ask the user which codes to acknowledge (`--ack`).

3. **Checkpoint 1: Review the plan (ASK USER BEFORE APPLYING)**
   Generate the deterministic plan file (and optional offline HTML report via `flaggrad plan report graduation-plan.json --html review.html --json`):
   ```bash
   flaggrad graduate <flag> --experiment <experimentId> --environment <envKey> --winner <on|off|control|rollout|VARIANT_KEY> --ack <CODE,CODE> --out graduation-plan.json --json
   ```
   Show the user:
   - Target files and affected test files (`plan.files`, `plan.affectedTests`)
   - Acknowledged reasons (`reasons`) and unverified assumptions (`notes`)
   - Exact approval token (`plan.token`) and expiry (`plan.expiresAt`)

   **Ask the user for explicit approval before applying.** Do not run `plan apply` until the user approves.

4. **Apply the approved plan & verify project tests (auto-restores on verify failure)**
   ```bash
   flaggrad plan apply graduation-plan.json --approve <token> --verify "<test-cmd>" --json
   ```
   Commit and open a PR for human merge and deployment.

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
