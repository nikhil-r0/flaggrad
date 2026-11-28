# FlagGrad — Final Specification (v1.1, hackathon freeze)

> **Every experiment deserves an ending.**
> Graduate a winning Flagsmith experiment into permanent code: verify the evidence, remove the losing branch, test the migration, and retire the flag only after the change is deployed.

**Status:** v1.1 frozen for the Toggle Wars hackathon (submission closes **Nov 29, 2026, 8 PM IST**).
**Contract:** requirement IDs below (`RDY-1`, `SCN-4`, …) are the link between this spec and the test suite. Changing behavior means changing this file and the matching tests in the same commit. `npm run status` shows every requirement as PASS / BACKLOG / FAIL.

Tracks: **Track 3** (self-hosted Flagsmith + reusable developer tool) and **Track 4** (Agent Skill on the Flagsmith CLI) are primary; **Track 2** is a bonus. One project is judged in each track entered (confirm on the Rules tab before submitting).

---

## 1. Product

**One line.** A Flagsmith-native engine that turns a completed experiment into a reviewable, evidence-backed code migration, and refuses when the evidence is missing.

**Core boundary.** FlagGrad does **not** decide which experiment should win. Flagsmith supplies the experiment evidence, the developer selects the winning variation, and FlagGrad verifies whether that decision can be safely translated into code.

**Differentiator.** Generic stale-flag scanners and "AI removes a flag" tools already exist. FlagGrad's value is the part in between: *is this experiment trustworthy, which behavior survives, what evidence supports removal, and what must a human still check.* It never claims a flag is "safe to delete" — only "ready for codemod", with the unverified assumptions listed.

### Non-goals (v1)
Dashboard, hosted service, database, custom auth, multi-language AST support (TypeScript/JavaScript only), wrapper/alias resolution, automatic winner selection by probability threshold, automatic deletion or archival without explicit confirmation, recomputing statistics that Flagsmith already computes.

## 2. Principles

1. **Fail closed.** Unknown or unreadable evidence never produces a passing result. It produces a review reason or a block. Statistical checks (SRM and sample sufficiency) fail closed as `BLOCKED`.
2. **Evidence, not assertion.** Every decision lists the checks behind it and the checks that were *not* performed.
3. **Trust Flagsmith for statistics; verify the code ourselves.** SRM, sample sufficiency, and Bayesian inference are read from Flagsmith's results, never reimplemented.
4. **Narrow transforms.** Two codemod pattern categories (boolean branch and variant equality ternary) done accurately with lexical scope preserved; everything else is reported as `uncertain` and left untouched.
5. **Humans approve.** Applying a plan needs an approval token for *that exact plan*, bound to the Flagsmith instance and project. Archiving needs explicit deployment confirmation.
6. **Archive last.** Order is: experiment complete → plan → approved apply → merge → deploy → zero-reference verification → archive. Archiving is metadata only; it does not remove the flag from API responses.
7. **Pure core, thin shell.** Decision logic, scanner, codemod and plan code do no IO and import no adapter. All IO sits behind explicit gateways (§4).

## 3. Scope

| Priority | Deliverable | Acceptance |
|---|---|---|
| P0 | Self-hosted Flagsmith integration | Real experiment, real results + evidence bundle captured via official CLI v2+ (`E2E-*`) |
| P0 | Readiness engine | Four-outcome decision with reason catalog (§5) |
| P0 | Scanner + two-category codemod | Golden + differential + property tests (§6, §7) |
| P0 | Plan / approve / apply / archive workflow | §8, §9 |
| P0 | CLI with stable JSON output | §10 |
| P0 | Agent Skill using the CLI | §13 |
| P1 | Same-file `const` key resolution, early-return guard transform, Feature Health read, dependency edge capture if endpoint restricted, reviewer suggestion | Marked `[P1]`; covered by `todo` tests or optional degraded path |
| P2 | OpenFeature, more languages, CI policy, wrapper resolution | README roadmap only |

## 4. Architecture

```
Flagsmith (self-hosted) ── official `flagsmith` CLI v2+ ─► FlagsmithCli (adapter)
                                                             │ normalizers: raw → Evidence pieces (fail closed)
Git repository ──────────────────────────────────────────► RepoGateway (GitRepo)
                                                             ▼
   ┌────────────────────────── pure core (no IO) ──────────────────────────┐
   │ scanner → codemod → readiness → plan (hash, token, staleness) → archive guard │
   └───────────────────────────────────────────────────────────────────────┘
                                                             ▼
                                      commands (graduate / apply / archive / inspect)
                                                             ▼
                                          CLI (--json envelope, exit codes)  ◄── Agent Skill
```

| Module | Responsibility | IO |
|---|---|---|
| `src/readiness.ts` | Evidence → decision + reasons + notes | none |
| `src/scanner.ts` | Source files → supported / uncertain / repo-wide dynamic findings | none |
| `src/codemod.ts` | One file + winner → new text (scope-preserving range edits) | none |
| `src/plan.ts` | Plan build, instance/project-bound hashing, approval token, staleness, decision record | none |
| `src/archive.ts` | Archive preconditions | none |
| `src/commands.ts` | Orchestration over gateways | via gateways |
| `src/cli.ts`, `src/cliSpec.ts` | Argument parsing, envelopes, exit codes | none (gateways injected) |
| `src/flagsmith/*` | CLI wrapper, runner (only Flagsmith `child_process` user), normalizers | process |
| `src/repo.ts` | Git-backed `RepoGateway` (fs + `git` `execFile` without shell, atomic multi-file rollback) | fs + git |

## 5. Evidence model and readiness engine

### 5.1 Decisions

| Decision | Meaning |
|---|---|
| `BLOCKED` | At least one block reason. No plan is produced. Cannot be acknowledged. |
| `NEEDS_REVIEW` | Only review reasons, at least one not acknowledged. A plan may be produced for reading; it cannot be applied. |
| `READY_AFTER_MANUAL_REVIEW` | Review reasons exist and **all** were explicitly acknowledged (`--ack CODE`). Acknowledgements and unverified assumptions are recorded. |
| `READY_FOR_CODEMOD` | Zero reasons. Every machine-verifiable check passed. |

Ranking, worst to best: `BLOCKED < NEEDS_REVIEW < READY_AFTER_MANUAL_REVIEW < READY_FOR_CODEMOD`.

### 5.2 Reason catalog

| Code | Severity | Raised when |
|---|---|---|
| `EXPERIMENT_NOT_FOUND` / `EXPERIMENT_RUNNING` / `EXPERIMENT_STATUS_UNKNOWN` | block | Status is `not_found` / `running` / `unknown` |
| `EXPERIMENT_FLAG_MISMATCH` | block | Experiment feature ID/name does not match the requested flag |
| `RESULTS_UNAVAILABLE` | block | `resultsAvailable` is false |
| `SRM_FAILED` | block | Flagsmith reports an SRM failure (`srm_p_value < 0.001`) when results are available |
| `SAMPLE_INSUFFICIENT` | block | Flagsmith reports too little data (`inference[winner]` null, `< 50` identities per variant, or `< 5` conversions on occurrence metrics) |
| `SAMPLE_UNKNOWN` | block | Sample sufficiency fields are missing or unreadable |
| `PROTECTED_FLAG` | block | Tag named `protected`, `donotdelete` or `permanent` (case-insensitive), or any tag with `is_permanent: true` |
| `WINNER_MISSING` / `WINNER_INVALID` | block | No winner / winner is not one of `experiment.variants` (`on`/`off` for boolean experiments) |
| `ALREADY_ARCHIVED` | block | Flag is archived (`is_archived: true`) |
| `NO_CODE_REFERENCES` | block | Zero supported and zero uncertain production references |
| `NO_APPLICABLE_CODEMOD` | block | Production references exist (e.g., uncertain only) but zero supported codemod transformations exist |
| `ENVIRONMENT_NOT_FOUND` | block | No environments in evidence, or a requested relevant environment is absent |
| `HEALTH_UNHEALTHY` | block | `[P1]` Feature Health evidence is explicitly `unhealthy` (unavailable or empty health is `not_checked` / `healthy` per captured `feature-health/events/`) |
| `SRM_UNKNOWN` | review | Results payload is valid and total exposures ≥ 100, but `payload.srm_p_value` is `null` (observed in Flagsmith 2.295.2 after completion rolls out 100% to winner or on segment-only splits); missing/corrupt results payload still yields `RESULTS_UNAVAILABLE` (`block`) |
| `ENV_DISAGREEMENT` | review | A relevant environment's `served` value ≠ the winner key (`on`/`off`/variant), including `split` |
| `ENV_STATE_UNKNOWN` | review | `served` is `unknown` |
| `SEGMENT_OVERRIDES_PRESENT` / `SEGMENT_OVERRIDES_UNKNOWN` | review | Segment overrides present (not compared against winner) / could not inspect |
| `IDENTITY_OVERRIDES_NOT_ENUMERATED` / `IDENTITY_OVERRIDES_PRESENT` | review | Not enumerated / enumerated with count > 0 |
| `DEPENDENTS_PRESENT` / `DEPENDENCIES_UNKNOWN` | review | Other features depend on this flag / could not inspect |
| `UNCERTAIN_REFERENCES` | review | Any uncertain production reference for this flag (including codemod-skipped ones) |

`ENV_DISAGREEMENT`, `SEGMENT_OVERRIDES_PRESENT` etc. aggregate details (environment keys) in one reason entry. Reasons are sorted block-first, then by code. Reports always carry **notes**: the verified scope (`ref@commit`), `results.as_of` / `is_final` freshness, any repository-wide `unresolved_dynamic_flag_access` limitations, and (when applicable) that Feature Health was `not_checked`. Report text never says "safe to delete/remove".

### 5.3 Requirements

- **RDY-1** [P0] Experiment `not_found`, `running` (`created`/`running`/`paused`) or `unknown` status, or an experiment whose feature mismatches the requested flag, each yield `BLOCKED` with the matching reason.
- **RDY-2** [P0] Unavailable results yield `BLOCKED` (`RESULTS_UNAVAILABLE`).
- **RDY-3** [P0] An SRM failure (`srm_p_value < 0.001`) yields `BLOCKED` (`SRM_FAILED`); `srm_p_value: null` with valid results payload and sufficient total exposures (`>= 100`) yields `SRM_UNKNOWN` (`NEEDS_REVIEW`, acknowledgeable); corrupt/missing results payload yields `RESULTS_UNAVAILABLE` (`BLOCKED`).
- **RDY-4** [P0] Protected flags (three reserved tag names, case-insensitive, or any tag with `is_permanent: true`) yield `BLOCKED`.
- **RDY-5** [P0] A missing or invalid winner yields `BLOCKED`, including a boolean winner on a variant experiment.
- **RDY-6** [P1] Unhealthy Feature Health yields `BLOCKED` (`HEALTH_UNHEALTHY`); unavailable health yields `not_checked` in notes/unverified and never passes silently as healthy.
- **RDY-7** [P0] An already-archived flag yields `BLOCKED`.
- **RDY-8** [P0] Zero supported and zero uncertain production references yields `BLOCKED` (`NO_CODE_REFERENCES`); uncertain-only references with zero supported transforms yield `BLOCKED` (`NO_APPLICABLE_CODEMOD`).
- **RDY-9** [P0] No environments, or a requested relevant environment missing from evidence, yields `BLOCKED` (`ENVIRONMENT_NOT_FOUND`).
- **RDY-10** [P0] An environment not serving the winner (including `split`) or with unknown state yields a review reason; `relevantEnvironments` restricts which environments are checked.
- **RDY-11** [P0] Present or uninspectable segment overrides yield review reasons.
- **RDY-12** [P0] Identity overrides not enumerated, or present, yield review reasons; enumerated-zero contributes nothing.
- **RDY-13** [P0] Dependents present, or dependencies unknown, yield review reasons.
- **RDY-14** [P0] Flag-specific uncertain references yield `UNCERTAIN_REFERENCES` (repository-wide `unresolved_dynamic_flag_access` findings appear in notes/unverified without triggering flag-specific `UNCERTAIN_REFERENCES`).
- **RDY-15** [P0] Insufficient sample (`SAMPLE_INSUFFICIENT`) or unreadable sample (`SAMPLE_UNKNOWN`) yield `BLOCKED`.
- **RDY-16** [P0] Acknowledgement semantics: all review reasons acknowledged → `READY_AFTER_MANUAL_REVIEW`; some → `NEEDS_REVIEW`; acknowledging a block reason has no effect and is never marked acknowledged.
- **RDY-17** [P0] `READY_FOR_CODEMOD` only with zero reasons, and is reachable when every check passes (identity overrides enumerated as zero, statistical checks passing).
- **RDY-18** [P0] Fail-closed property: no evidence containing any unknown/unenumerated token yields `READY_FOR_CODEMOD`.
- **RDY-19** [P0] Monotonicity: worsening any single piece of evidence never improves the decision rank; acknowledging reasons never worsens it and never lifts a block.
- **RDY-20** [P0] The engine is deterministic and does not mutate its input.
- **RDY-21** [P0] Reports include the verified-scope note, results `as_of` freshness (when available), and never use the phrase "safe to delete" or "safe to remove".

## 6. Scanner

`scanSources(files, { flagKey, methods?, receivers? })` is pure. Default read methods (assumption A9): boolean `hasFeature`, `isFeatureEnabled`; value `getValue`, `getFeatureValue`. Receiver matching is configurable (defaulting to receiver-agnostic matching, explicitly documented as a known false-positive risk, or restricted via `receivers` / Flagsmith import detection).

Finding scopes:
```ts
type ScanFindingScope = "flag" | "repository";
```
- Flag-specific findings target `flagKey` directly.
- Repository-wide unresolved dynamic calls (`flagsmith.hasFeature(dynamicExpr)`) are recorded with `scope: "repository"` and `reason: "unresolved_dynamic_flag_access"` so they appear in report notes/limitations without falsely flagging every unrelated flag graduation.

### 6.1 Supported (codemod-able) references — two pattern categories

1. **Boolean branch**
   - `boolean_if`: `if (R.hasFeature("key")) { … } [else …]` — no negation, no `&&`/`||`, block does not end in return/throw/break/continue unless an `else` exists.
   - `boolean_ternary`: `R.hasFeature("key") ? X : Y`.
2. **Variant equality ternary**
   - `variant_ternary`: `R.getValue("key") === "lit" ? X : Y` and `!==`.

### 6.2 Uncertain / limitation findings (reason → shape)

| Reason | Scope | Shape |
|---|---|---|
| `unresolved_dynamic_flag_access` | `repository` | read method called with a non-literal key (`key: null`) |
| `dynamic_key` | `flag` | dynamic expression directly proven to reference or interpolate `flagKey` (e.g. template/const fallback) |
| `negated_condition` | `flag` | `if (!R.hasFeature("key"))` |
| `compound_condition` | `flag` | key read inside `&&` / `||` / other binary conditions |
| `unsupported_condition_shape` | `flag` | key read in any other position (e.g. `const on = R.hasFeature("key")`) |
| `early_return_form` | `flag` | `if (R.hasFeature("key")) { …return… }` with no `else` |
| `react_hook` | `flag` | key appears as a string in the array passed to `useFlags(...)` |
| `unclassified_literal` | `flag` | key appears as any other string literal (config objects, constants) |
| `unparseable_file` | `flag` | file contains the key and has syntax errors |
| `winner_kind_mismatch` | `flag` | (codemod only) boolean winner on a variant pattern, or the reverse |

### 6.3 Requirements

- **SCN-1** [P0] Boolean reads in `if` and ternary conditions are reported as supported with file and 1-based line.
- **SCN-2** [P0] Variant equality ternaries (`===` and `!==`) are supported and record the compared literal and operator.
- **SCN-3** [P0] Keys match exactly: `new_checkout_v2`, `old_new_checkout` do not match `new_checkout`.
- **SCN-4** [P0] Dynamic-key reads are separated into `repository`-scoped `unresolved_dynamic_flag_access` vs. `flag`-scoped `dynamic_key` so unrelated dynamic calls do not cause per-flag false-positive `UNCERTAIN_REFERENCES`.
- **SCN-5** [P0] Negated, compound, bare-value and early-return shapes are uncertain with their specific reasons.
- **SCN-6** [P0] `useFlags([...])` containing the key is uncertain `react_hook`.
- **SCN-7** [P0] Any other string literal equal to the key is uncertain `unclassified_literal`.
- **SCN-8** [P0] References in test files (`tests/`, `__tests__/`, `*.test.*`, `*.spec.*`) are reported separately in `testRefs`.
- **SCN-9** [P0] `node_modules`, `dist`, `build`, `coverage`, `.git` are ignored entirely; AST scanning covers `.ts .tsx .js .jsx .mjs .cjs` only; other text files can only produce text mentions.
- **SCN-10** [P0] Mentions in comments or non-source text files are reported as `textMentions` and never as references.
- **SCN-11** [P0] Line numbers are correct for CRLF files and non-ASCII content.
- **SCN-12** [P0] A file containing the key that cannot be parsed is reported `unparseable_file`, never silently skipped.
- **SCN-13** [P1] A same-file `const` string binding used as the key resolves to a supported reference.
- **SCN-14** [P1] Early-return guards (`if (flag) { return A } return B`) become supported references.

## 7. Codemod

`applyCodemod({ file, flagKey, winner })` returns `{ output, changed, applied[], skipped[] }`. It edits by source ranges (not by re-printing the AST), so untouched text is byte-identical.

| Category / Shape | Winner → kept side |
|---|---|
| `boolean_if` | enabled → then-block contents (lexical scope preserved via `{ ... }` block when block contains lexical declarations `const`/`let`/`class`/`function`, or unwrapped directly when safe); disabled → else-block contents (with same scope rule), or the whole statement removed if there is no `else`. `else if` chains: disabled → the `else if` statement becomes the statement. |
| `boolean_ternary` | enabled → consequent; disabled → alternate |
| `variant_ternary` | `=== lit`: winner equals lit → consequent, else alternate. `!== lit`: inverted. |

Rules: re-indented cleanly to the replaced statement's indentation; line endings (LF/CRLF) are preserved; comments inside the kept branch are preserved and comments in the dropped branch are removed; a JSX expression container whose kept branch is a JSX element is replaced by the element itself (`{c ? <A/> : <B/>}` → `<A/>`); imports and unrelated code are never touched (no unused-import cleanup in v1); other flag keys are never touched.

- **CMD-1** [P0] `boolean_if` keeps the correct side for both winners, including the no-`else` case, while preserving lexical scope when declarations exist.
- **CMD-2** [P0] `boolean_ternary` keeps the correct side for both winners.
- **CMD-3** [P0] `variant_ternary` handles `===` and `!==` with winner equal and not equal to the literal.
- **CMD-4** [P0] A winner/pattern kind mismatch leaves the code unchanged and reports `winner_kind_mismatch` in `skipped`.
- **CMD-5** [P0] Uncertain shapes are never modified (`output === input`, `changed === false`).
- **CMD-6** [P0] Text outside the edited ranges is byte-identical; CRLF and indentation are preserved.
- **CMD-7** [P0] Output always parses without syntax errors.
- **CMD-8** [P0] Applying the codemod to its own output changes nothing (idempotent).
- **CMD-9** [P0] Semantic equivalence: for every golden case, winner and argument set, original code run with a client serving the winner behaves identically to the transformed code (including no variable collision when lexical declarations exist).
- **CMD-10** [P0] Multiple occurrences in one file are all transformed; other flags in the same file are untouched.
- **CMD-11** [P0] Imports and unrelated statements are untouched.
- **CMD-12** [P0] JSX expression containers are unwrapped cleanly.
- **CMD-13** [P0] Comments follow the kept branch.
- **CMD-14** [P0] `else if` chains are handled for both winners.

## 8. Plan, approval, decision record

### 8.1 Plan file (`graduation-plan.json`)

```jsonc
{
  "version": 1,
  "instance": {
    "apiUrl": "http://localhost:8000",
    "organisationId": "1",
    "projectId": "1",
    "environmentKey": "<client-side-sdk-key>"
  },
  "flag": "checkout_variant", "experimentId": "42", "environment": "production",
  "winner": { "kind": "variant", "value": "B" },
  "decision": "READY_AFTER_MANUAL_REVIEW",           // never BLOCKED
  "reasons": [ { "code": "...", "severity": "review", "acknowledged": true, "details": [] } ],
  "unverified": ["identity overrides were not enumerated"],
  "evidenceHash": "<sha256 of Flagsmith-sourced evidence + instance/project identity>",
  "repo": { "commit": "<sha>", "dirty": false },
  "files": [ { "path": "src/checkout.tsx", "beforeSha256": "…", "after": "<full new text>", "afterSha256": "…" } ],
  "affectedTests": ["tests/checkout.test.tsx"],     // listed, never modified
  "planHash": "<sha256 of the canonical plan without planHash>"
}
```

`evidenceHash` covers instance identity (`apiUrl`, `organisationId`, `projectId`), flag, experiment (minus `fetchedAt`), winner, environments, dependencies and health — **not** code evidence. The **approval token** is the first 12 hex characters of `planHash`.

### 8.2 Apply protocol & Multi-file Rollback
`plan apply <file> --approve <token>` re-fetches Flagsmith evidence (matching `instance.apiUrl` and `projectId`) and repo state and refuses (without writing) unless: plan hash is intact, token matches, decision is `READY_*`, `evidenceHash` is unchanged, HEAD commit is unchanged, the working tree is clean, and every touched file still has its recorded `beforeSha256`.

Multi-file write strategy: snapshot original contents/modes of all target files, write each file via staging temp file + atomic rename within the repo directory, and if **any** write fails, roll back every previously modified file to its original snapshot before returning an error. Apply never archives.

### 8.3 Decision record
`renderDecisionRecord(plan)` returns deterministic Markdown for the PR body: Flagsmith instance/project/environment, experiment, results `as_of`, winner, per-reason status (acknowledged or not), unverified assumptions, verified scope (commit), changed files, affected tests, and the statement that archival is a separate post-deploy step. No "safe to delete/remove".

- **PLN-1** [P0] A plan has all schema fields (including `instance` binding) and a `planHash` equal to the recomputed canonical hash; building twice from the same input is identical.
- **PLN-2** [P0] Any modification of a plan (files, decision, reasons, instance) is detected as `PLAN_TAMPERED`.
- **PLN-3** [P0] Applying needs the exact token: missing → `APPROVAL_MISSING`, wrong → `APPROVAL_MISMATCH`.
- **PLN-4** [P0] Changed Flagsmith evidence or target instance/project since planning is refused as `FLAGSMITH_DRIFT`.
- **PLN-5** [P0] Changed HEAD, changed file content, or a dirty tree is refused (`REPO_COMMIT_CHANGED`, `FILE_CHANGED`, `REPO_DIRTY`).
- **PLN-6** [P0] `evidenceHash` ignores `fetchedAt` and key order and changes when any environment's served value or instance/project identity changes.
- **PLN-7** [P0] A plan cannot be built from a `BLOCKED` report; a `NEEDS_REVIEW` plan exists but is refused as `NOT_READY`.
- **PLN-8** [P0] Plans and decision records record acknowledged reasons, unverified assumptions, the verified commit and the winner, deterministically.
- **PLN-9** [P0] Multi-file writing stages and rolls back all modified files if any single write fails, leaving every file byte-identical to before apply.
- **PLN-10** [P0] Applying a plan never calls a Flagsmith mutating endpoint.

## 9. Archive

`archive <flag> --ref <ref> [--dry-run] [--confirm-deployed]` scans the content **at the git ref** (not the working tree) and re-fetches fresh Flagsmith flag metadata (`feature get`, `feature list --include-archived`) immediately before mutating.

Precondition check order: (1) repository verified, (2) flag not protected, (3) flag not already archived, (4) zero references remain at requested ref, (5) deployment confirmed.

Refusals: `DEPLOY_NOT_CONFIRMED`, `REFERENCES_REMAIN` (any supported, uncertain, **or test** reference), `PROTECTED_FLAG`, `ALREADY_ARCHIVED`, `NO_REPOSITORY_VERIFIED`. Text mentions are warnings.

On success, **zero or more read calls** are followed by **exactly one mutating Flagsmith call** (`flagsmith feature update <flag> --archive`). On refusal or `--dry-run`, **zero mutating calls** are made. Output always states what was verified (ref, commit, files scanned) and that other repositories/clients were not.

- **ARC-1** [P0] Archive is refused without `--confirm-deployed`.
- **ARC-2** [P0] Archive is refused while any production or test reference (supported or uncertain) remains.
- **ARC-3** [P0] Text mentions alone do not block; they are reported as warnings.
- **ARC-4** [P0] Protected flags are refused (verified fresh immediately before mutation).
- **ARC-5** [P0] Already-archived flags are refused (verified fresh immediately before mutation).
- **ARC-6** [P0] Output records the verified ref, commit SHA, files scanned and the scope limitation.
- **ARC-7** [P0] The scan reads content at the ref, not the working tree (uncommitted edits neither help nor hurt).
- **ARC-8** [P0] No scannable repository → `NO_REPOSITORY_VERIFIED` refusal.
- **ARC-9** [P0] Exactly one mutating archive call on success; zero mutating calls on refusal and on `--dry-run`.

## 10. CLI

```
flaggrad experiment inspect <experimentId> --environment <key> [--json]
flaggrad graduate <flag> --experiment <id> --environment <key> --winner <on|off|control|VARIANT_KEY>
                  [--environments a,b] [--ack CODE,CODE] [--out plan.json] [--dry-run] [--include-diff] [--repo <path>] [--json]
flaggrad plan apply <plan.json> --approve <token> [--repo <path>] [--json]
flaggrad archive <flag> --ref <ref> [--confirm-deployed] [--dry-run] [--repo <path>] [--json]
```

`graduate` flow: fetch flag/experiment/results/per-environment flag states/dependency/health evidence → resolve winner (`control` → experiment's control variant; `on`/`off` → boolean; otherwise `VARIANT_KEY` matched against multivariate options) → scan working tree → run codemod per file with supported references (skipped patterns count as uncertain) → assemble evidence → evaluate readiness with `--ack` → build plan unless `BLOCKED` → write `--out` only when not `--dry-run`.

**Exit codes:** `0` ok · `2` usage · `10` BLOCKED · `11` NEEDS_REVIEW (also `NOT_READY` on apply) · `12` plan stale (drift/commit/file/dirty) · `13` archive refused · `14` approval invalid (missing/mismatch/tampered) · `20` Flagsmith error.

**JSON envelope** (stdout, when `--json`): `{ ok, command, exitCode, decision?, reasons?[{code,severity,acknowledged,details}], notes?, plan?{file?,token,planHash,files[],affectedTests[]}, experiment?, archive?, error?{code,message} }`. Messages are omitted from `reasons` (codes only) to save tokens; diffs appear only with `--include-diff`; raw API payloads never appear.

- **CLI-1** [P0] Exit codes follow the table above for every outcome.
- **CLI-2** [P0] `--json` output always contains `ok`, `command`, `exitCode`; failures contain `error.code` and `error.message`.
- **CLI-3** [P0] `--dry-run` writes no files and makes no mutating Flagsmith call.
- **CLI-4** [P0] Everything is read-only by default: `graduate` without `--out` writes nothing; `archive` without `--confirm-deployed` archives nothing.
- **CLI-5** [P0] Unknown commands/flags, missing required flags or arguments exit `2` with a usage message.
- **CLI-6** [P0] Flagsmith failures exit `20` with a typed code, no stack trace, and secrets redacted.
- **CLI-7** [P0] Winner resolution: `control` → control variant, `on`/`off` → boolean, anything else → `VARIANT_KEY`; `--winner` is required.
- **TOK-1** [P0] Token budget: `graduate --json` ≤ 3,000 characters and `experiment inspect --json` ≤ 1,500 characters for the reference scenario.
- **TOK-2** [P0] Diffs are included only with `--include-diff`; raw API payloads never.

## 11. Flagsmith adapter

All Flagsmith access goes through the official CLI v2+ via `FlagsmithCli`, using `execFile` with an argument array (never a shell string). Credentials travel in the process environment only; for self-hosted URLs away from `api.flagsmith.com`, CLI v2.0.0 requires host-scoped credentials (`FLAGSMITH_API_KEY_<host>_<port>`, e.g. `FLAGSMITH_API_KEY_localhost_8000`) rather than `FLAGSMITH_API_KEY`. Raw responses are converted by normalizers that never throw and never invent values.

Verified CLI v2.0.0 commands (verified against live Flagsmith v2.295.2 in `tests/fixtures/captured/`):
- Project feature definition & variants: `flagsmith feature get <name> --json` (note: CLI strips `tags` and `is_archived`)
- Feature list including archived state: `flagsmith feature list --include-archived --json`
- Full feature metadata (`tags`, `is_archived`, `num_segment_overrides`, `num_identity_overrides`, `is_num_identity_overrides_complete`): `flagsmith api api/v1/projects/<project_id>/features/<feature_id>/ --json`
- Project tags (`id`, `label`, `is_permanent`): `flagsmith api api/v1/projects/<project_id>/tags/ --json`
- Per-environment served state, variant weights, and override counts: `flagsmith flag get <feature> --environment <sdk_key> --json`
- Feature archival (only mutating CLI call): `flagsmith feature update <name> --archive`
- Experiment details: `flagsmith api api/v1/environments/<env_key>/experiments/<id>/ --json`
- Experiment results (`results.as_of`, `results.is_final`, `results.payload.srm_p_value`, `results.payload.metrics[].variants`, `results.payload.metrics[].inference`): `flagsmith api api/v1/environments/<env_key>/experiments/<id>/results/ --json` (refresh via `-X POST ...results/refresh/`)
- Feature dependents: `flagsmith api api/v1/environments/<env_key>/features/<feature_id>/dependents/ --json`
- `[P1]` Feature Health events: `flagsmith api api/v1/projects/<project_id>/feature-health/events/ --json`

- **ADP-1** [P0] The CLI is always invoked with an argument array and no shell.
- **ADP-2** [P0] Feature names and API paths are validated before spawning (rejects injection-shaped, option-shaped and traversal input).
- **ADP-3** [P0] Credentials are passed only via the environment, never in argv or logs.
- **ADP-4** [P0] Failures map to typed errors: `CLI_NOT_FOUND`, `AUTH`, `RATE_LIMITED`, `TIMEOUT`, `BAD_OUTPUT`, `API_ERROR`.
- **ADP-5** [P0] Normalizers map raw payloads to evidence, and degrade unreadable or missing fields to `unknown` without throwing.
- **ADP-6** [P0] CLI versions below 2 are rejected with `CLI_TOO_OLD`.
- **ADP-7** [P0] Architecture: core modules (`readiness`, `scanner`, `codemod`, `plan`, `archive`) import no adapter, `fs`, `child_process` or network module; `GitRepo` in `src/repo.ts` is the sole Git/fs gateway and `src/flagsmith/runner.ts` is the sole Flagsmith process runner.

### Assumptions register (each has an owner test or verification step)

| ID | Assumption | Status / Verification |
|---|---|---|
| A1 | Shape of `GET …/experiments/{id}/results/` | **Captured & verified** in `tests/fixtures/captured/experiment-results.json`: `{ results: { as_of, last_error_at, refresh_requested_at, is_final, payload: { srm_p_value, metrics[].variants, metrics[].inference, exposures_timeseries } } }`. Note: Flagsmith 2.295.2 emits `srm_p_value: null` once completion sets env default to 100% winner, so `null` on valid payload maps to `SRM_UNKNOWN` (`review`). |
| A2 | Argv syntax of `flagsmith api` | **Verified** on `flagsmith v2.0.0` (`flagsmith api <path> -X <method> --json`) |
| A3 | `feature get/list/update --archive` and `flag get --environment` argv | **Verified** on `flagsmith v2.0.0` (`feature get` omits `tags`/`is_archived`, so raw `api/v1/projects/<id>/features/<fid>/` + `tags/` are also used) |
| A4 | Identity override enumeration | **Captured & verified**: `flag get` returns integer `identity_overrides` (`0` = enumerated zero, `> 0` = `IDENTITY_OVERRIDES_PRESENT`), and feature API returns `num_identity_overrides` + `is_num_identity_overrides_complete` |
| A5 | Feature dependents readable via `api/v1/environments/<env>/features/<id>/dependents/` | **Captured & verified** in `tests/fixtures/captured/dependents.json` (`{ results: [] }`) |
| A6 | Feature Health readable via `api/v1/projects/<id>/feature-health/events/` | **Captured & verified** in `tests/fixtures/captured/feature-health.json` (`[]`) — `[P1]` |
| A7 | Feature-name charset `^[A-Za-z0-9_][A-Za-z0-9_.-]{0,149}$` | Compare with Flagsmith project settings |
| A8 | Experiment-completion rollout selection exists (`rollout_decision`, `rollout_variant`) | **Captured & verified** in `tests/fixtures/captured/experiment.json`; `--winner` remains explicit |
| A9 | JS SDK read methods (`hasFeature`, `getValue`; Node `isFeatureEnabled`, `getFeatureValue`) | SDK docs; configurable via `methods` and optional `receivers` |
| A10 | CLI stderr wording for auth / host-scoped creds / rate-limit errors | **Partially verified**: host-scoped `FLAGSMITH_API_KEY_<host>_<port>` confirmed for self-hosted URLs |

## 12. Security

- **SEC-1** [P0] Secrets (env values of KEY/TOKEN/SECRET/PASSWORD variables; `Api-Key`/`Token`/`Bearer` values) are redacted from errors, stdout and stderr.
- **SEC-2** [P0] Plan files and decision records contain no environment values or credentials.
- **SEC-3** [P0] File writes outside the repository root (including `..` traversal) are rejected before anything is written.
- **SEC-4** [P0] No shell execution in `src/`: no `exec(`/`execSync(`, no `shell: true`, no `eval`/`new Function`; Flagsmith `child_process` appears only in `src/flagsmith/runner.ts` and Git `execFile` only in `src/repo.ts`.

## 13. Agent Skill (`skills/flaggrad-graduate/SKILL.md`)

Follows the Agent Skills layout: YAML frontmatter (`name` equal to the directory name, kebab-case; `description` 1–1024 characters) and a Markdown body. All Flagsmith reads and mutations in the skill go exclusively through the `flaggrad` CLI (always with `--json`), never raw `flagsmith … --archive`. Standard local development tools (e.g., running test suites like `npm test` or git/PR commands) may be used outside Flagsmith operations.

Workflow: inspect experiment → `graduate --dry-run` → interpret decision (BLOCKED: stop and explain; NEEDS_REVIEW: show reasons and ask which to acknowledge) → **Checkpoint 1: Review the plan** (show files, reasons, unverified assumptions; ask for approval) → `graduate --out` + `plan apply --approve <token>` → tests, PR (human merges and deploys) → **Checkpoint 2: Confirm deployment before archive** → `archive --dry-run` → `archive --confirm-deployed`.

- **SKL-1** [P0] Frontmatter is valid: `name` matches the directory, kebab-case; `description` is 1–1024 characters.
- **SKL-2** [P0] Every `flaggrad` command in the skill's code blocks parses against the CLI spec (no drift).
- **SKL-3** [P0] The skill contains the two named checkpoints, each instructing to ask the user; `plan apply` appears only after Checkpoint 1 and `--confirm-deployed` only after Checkpoint 2.
- **SKL-4** [P0] The skill is compact: ≤ 300 lines and ≤ 2,500 estimated tokens.
- **SKL-5** [P0] No code block runs `flagsmith feature update` directly.
- **SKL-6** [P0] Every `flaggrad` command in the skill passes `--json`.

## 14. Demo scenarios

- **DEM-1** [P0] Dev and Prod disagree: `graduate` exits 11 (`NEEDS_REVIEW`, `ENV_DISAGREEMENT`); the plan cannot be applied (exit 11).
- **DEM-2** [P0] Protected flag: `graduate` exits 10 with no plan; `archive` is refused (`PROTECTED_FLAG`).
- **DEM-3** [P0] Happy path: acknowledged review → plan → approved apply rewrites the code → archive refused until the change is on the ref and deployment is confirmed → exactly one mutating archive call.

## 15. Fixtures and release gates

Every fixture standing in for a Flagsmith response declares `_meta.provenance` as `assumed` or `captured`.

- **FIX-1** [P0] Every Flagsmith fixture declares provenance (`assumed` | `captured`).
- **FIX-2** [P0] Release gate: with `FLAGGRAD_REQUIRE_CAPTURED=1`, no Flagsmith fixture may still be `assumed`.
- **E2E-1** [P0] Gate (needs a running instance): `flagsmith` is v2+ and its help shows `feature update --archive`, `flag get`, and the `api` command.
- **E2E-2** [P0] Gate: capture a complete integration evidence bundle (`experiment.json`, `experiment-results.json`, `feature.json`, `feature-list.json`, `flag-env.json`, `dependents.json`) from the live self-hosted instance into `tests/fixtures/captured/`.
- **E2E-3** [P0] Gate: `experiment inspect` against the real instance returns a normalized completed experiment with readable SRM/sample fields and `as_of` timestamp.
- **E2E-4** [P0] Gate: full `graduate --dry-run` against the real instance on a fixture repository reaches a non-`BLOCKED` decision for a completed experiment.
- **TRC-1** [P0] Every spec requirement has at least one test (P0: a non-`todo` test).

## 16. Submission checklist

1. `npm run gate` exits 0 with E2E run (`npm run test:e2e`) and `FLAGGRAD_REQUIRE_CAPTURED=1`.
2. Public repo, MIT license, README with a 2-minute self-hosted quickstart, supported-patterns table and limitations.
3. Demo video: problem → refusal scenarios (DEM-1, DEM-2) → happy path (DEM-3) → run against a repository that is not the demo repo.
4. Track 4: skill executed live; record the token count of the run. Track 3: self-hosted instance, reusable by others without asking you.
