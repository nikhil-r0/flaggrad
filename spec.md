# FlagGrad — Final Specification (v2.0)

> **Every experiment deserves an ending.**
> Graduate a winning Flagsmith experiment into permanent code: verify the evidence, remove the losing branch, prove the migration still works, and retire the flag only after the change is deployed.

**Supersedes:** `v1.1`. All `v1.1` requirement IDs are retained; changed requirements are marked `(Δ v2)`. New IDs are listed in §20.
**Status:** Deadline **Nov 29, 2026, 8 PM IST** (confirmed on the Toggle Wars hackathon page). Tracks: **Track 3** and **Track 4** primary; **Track 2** bonus.
**Contract:** requirement IDs (`RDY-1`, `WIN-1`, …) link this spec to the test suite. Changing behavior means changing this file and the matching tests in the same commit. `npm run status` reports every requirement as PASS / BACKLOG / FAIL.

---

## 0. What changed from v1.1

1. **Winner model carries `key` and served `value` (`WIN-1…4`):** Flagsmith variation keys and `getValue()` values are different fields. A `key ≠ value` case silently picks the wrong branch if conflated.
2. **`--winner rollout` (`WIN-2`, `RDY-25`):** Resolves the rollout variant Flagsmith recorded when the experiment completed; an explicit winner that disagrees is flagged.
3. **Apply → verify → auto-rollback (`VER-1…4`, `DEM-7`):** `plan apply --verify "<cmd>"` runs the project's own checks and restores every file on failure (exit `15`), without passing Flagsmith credentials to the command.
4. **SRM evidence continuity via snapshots (`SNP-1…3`, `RDY-23`, `DEM-6`):** Flagsmith `2.295.2` returns `srm_p_value: null` once completion rolls out 100% to winner. A hash-bound, instance-bound snapshot captured before completion lifts `SRM_UNKNOWN`.
5. **Plan expiry & results-finality (`PLN-11`, `RDY-22`):** Bounds staleness in time and flags non-final results (`is_final === false`).
6. **`flaggrad doctor` (`DOC-1…5`, `SKL-7`):** Verifies CLI version, host-scoped credential env var names, API reachability, git repo, Node version; Skill Step 0 runs `doctor`.
7. **`flaggrad candidates` (`CND-1…3`):** Experiment graduation backlog listing completed experiments whose code still contains the flag.
8. **`flaggrad plan report` (`RPT-1…4`):** Static, offline, HTML-escaped review page for a graduation plan.
9. **Secrets hygiene (`SEC-5`, `SEC-6`):** Plans store a non-secret `environmentId` (never `environmentKey`), captured fixtures are scrubbed, and `src/` contains zero network imports.
10. **Release hygiene (`REL-1…5`):** One-command quickstart verification, pinned Flagsmith compose (`2.295.2`), `CONTRIBUTING.md` & `SECURITY.md`, CI workflow, and README/spec consistency test.
11. **Four new demo scenarios (`DEM-4…7`):** loser/control, SRM-failed refusal, snapshot-backed happy path, verify-failure rollback.
12. **Ring 3 stretch specs gated `[P1]` (`CIX`, `PRC`, `LDG`, `WSP`, `OWN`, `SCN-15/16`):** Planned via `it.todo` until Ring 1 + Ring 2 + README + demo video are green.

---

## 1. Product

**One line.** A Flagsmith-native engine that turns a completed experiment into a reviewable, evidence-backed code migration, proves it with the project's own checks, and refuses when the evidence is missing.

**Core boundary.** FlagGrad does **not** decide which experiment should win. Flagsmith supplies the experiment evidence, the developer selects (or confirms Flagsmith's recorded) winner, and FlagGrad verifies whether that decision can be translated into code safely.

**Differentiator.** Stale-flag scanners and "AI removes a flag" tools already exist. FlagGrad owns the step between *experiment finished* and *flag gone*: is this experiment trustworthy, which behavior survives, what evidence supports removal, did the project's checks pass afterwards, and what must a human still confirm. It never says "safe to delete" or "safe to remove" — only "ready for codemod", with unverified assumptions listed.

### Non-goals
Dashboard or hosted service, database, custom auth, automatic winner selection by probability threshold, auto-merge, auto-archive without confirmation, recomputing statistics Flagsmith already computes, multi-language support in v2.

---

## 2. Principles

1. **Fail closed.** Unknown or unreadable evidence never passes. Statistical checks (SRM, sample sufficiency) fail closed as `BLOCKED` unless a documented continuity source applies (§7).
2. **Evidence, not assertion.** Every decision lists the checks behind it and the checks not performed.
3. **Trust Flagsmith for statistics; verify the code ourselves.** SRM, sample sufficiency and Bayesian inference come from Flagsmith's results.
4. **Narrow, scope-preserving transforms.** Two pattern categories done accurately; everything else is uncertain and untouched.
5. **Humans approve.** Applying a plan needs an approval token for *that exact plan*, bound to the Flagsmith instance and project, valid for a limited time. Archiving needs explicit deployment confirmation.
6. **Prove, then keep.** A migration is applied together with the project's verification command; failure restores every file.
7. **Archive last.** Experiment complete → plan → approved apply + verify → merge → deploy → zero-reference verification → archive. Archiving is metadata-only.
8. **Pure core, thin shell.** Decision logic, scanner, codemod, winner, snapshot, report and plan code do no IO and import no adapter. All IO sits behind gateways (§4).
9. **No surprises.** FlagGrad itself makes no direct network calls (Flagsmith traffic goes through the official CLI; optional PR creation through `gh`), sends no telemetry, and never passes credentials to verification commands.
10. **Evidence continuity.** Evidence Flagsmith stops reporting after a state change (e.g., SRM after rollout) can be carried forward only as a hash-bound, instance-bound snapshot captured from Flagsmith's own values.

---

## 3. Scope, rings and cut line

- **Ring 1 [P0]:** `WIN-1…4`, `RDY-22`, `RDY-25`, `PLN-11`, `SEC-5`, `SEC-6`, `VER-1/2`, `DOC-1…3`, `DOC-5`, `SCN-17/18`, `CMD-15/16`, `DEM-4/5/7`, `REL-1…5` (plus all v1.1 P0s).
- **Ring 2 [P0]:** `SNP-1…3`, `RDY-23`, `DEM-6`, `RPT-1…4`, `CND-1…3`, `SKL-7`.
- **Ring 3 [P1] (gated backlog):** `RDY-6`, `RDY-24`, `WIN-5`, `SCN-13/14/15/16`, `VER-3/4`, `DOC-4`, `WSP-1…3`, `TOK-3`, `CIX-1…3`, `PRC-1…3`, `LDG-1…2`, `OWN-1`, `SKL-8/9`.
- **Roadmap (README only):** OpenFeature, Python adapter, SARIF, MCP wrapper, VS Code surface, batch graduation.

---

## 4. Architecture

```text
Flagsmith (self-hosted or Cloud) ── official `flagsmith` CLI v2+ ─► FlagsmithCli (adapter)
                                                                      │ normalizers: raw → Evidence pieces (fail closed)
Git repository(ies) ─────────────────────────────────────────────► RepoGateway (GitRepo)
                                                                      ▼
  ┌──────────────────────────── pure core (no IO) ─────────────────────────────┐
  │ scanner → codemod → winner → readiness → plan (hash, token, expiry) → archive guard │
  │                       snapshot ──────────────── report (HTML)              │
  └────────────────────────────────────────────────────────────────────────────┘
                                                                      ▼
  commands: doctor · experiment inspect|snapshot · candidates · graduate · plan apply|report · archive
                                                                      ▼
                                          CLI (--json envelope, exit codes)  ◄── Agent Skill
```

| Module | Responsibility | IO |
|---|---|---|
| `src/readiness.ts` | Evidence → decision + reasons + notes | none |
| `src/winner.ts` | `--winner` resolution (`key` ↔ `value`, `rollout`) | none |
| `src/scanner.ts` | Source files → supported / uncertain / repo-wide findings | none |
| `src/codemod.ts` | One file + winner → new text (range edits) | none |
| `src/plan.ts` | Plan build, hashing, token, expiry, staleness, decision record | none |
| `src/snapshot.ts` | Snapshot build/verify (hash, binding) | none |
| `src/archive.ts` | Archive preconditions | none |
| `src/report.ts` | Plan → static HTML (escaped) | none |
| `src/commands.ts` | Orchestration over gateways | via gateways |
| `src/cli.ts`, `src/cliSpec.ts` | Parsing, envelopes, exit codes | none |
| `src/flagsmith/*` | CLI wrapper, runner (only Flagsmith process user), normalizers | process |
| `src/repo.ts` | Git-backed gateway (`execFile` without shell, mode-preserving atomic rollback, symlink guard) | fs + git |
| `src/verify.ts` | Verification command runner (`execFile` without shell, sanitized env) | process |

---

## 5. Evidence model and readiness engine

### 5.1 Decisions

| Decision | Meaning |
|---|---|
| `BLOCKED` | ≥ 1 block reason. No plan is produced. Cannot be acknowledged. |
| `NEEDS_REVIEW` | Only review reasons, ≥ 1 unacknowledged. Plan may be built for reading; cannot be applied. |
| `READY_AFTER_MANUAL_REVIEW` | Review reasons exist and **all** were explicitly acknowledged (`--ack CODE`). Acknowledgements and unverified assumptions are recorded. |
| `READY_FOR_CODEMOD` | Zero reasons. Every machine-verifiable check passed. |

Rank, worst → best: `BLOCKED < NEEDS_REVIEW < READY_AFTER_MANUAL_REVIEW < READY_FOR_CODEMOD`.

### 5.2 Reason catalog

| Code | Severity | Raised when |
|---|---|---|
| `EXPERIMENT_NOT_FOUND` / `EXPERIMENT_RUNNING` / `EXPERIMENT_STATUS_UNKNOWN` | block | Status `not_found` / `running` (`created`, `running`, `paused`) / `unknown` |
| `EXPERIMENT_FLAG_MISMATCH` | block | Experiment's feature ID/name ≠ requested flag |
| `RESULTS_UNAVAILABLE` | block | No usable results payload |
| `SRM_FAILED` | block | Flagsmith SRM p-value `< 0.001` (live, or from valid snapshot when live is null) |
| `SAMPLE_INSUFFICIENT` / `SAMPLE_UNKNOWN` | block | Flagsmith reports too little data / sufficiency unreadable; numeric minimums (`50` identities/variant, `5` occurrence conversions) live in one constant `SAMPLE_SUFFICIENCY_THRESHOLDS` in `src/flagsmith/normalizers.ts` |
| `PROTECTED_FLAG` | block | Tag `protected` / `donotdelete` / `permanent` (case-insensitive), `is_permanent: true`, or unreadable/unresolved tag metadata (`tags.status === "unknown"`) |
| `WINNER_MISSING` / `WINNER_INVALID` | block | No winner / not a variation of this experiment |
| `WINNER_VALUE_UNKNOWN` | block | Valid variation key, but served `value` cannot be determined (`WIN-3`) |
| `HEALTH_UNHEALTHY` | block | `[P1]` Feature Health explicitly `unhealthy` |
| `ALREADY_ARCHIVED` | block | Flag archived (or archive state `unknown`) |
| `NO_CODE_REFERENCES` | block | Zero supported and zero flag-scoped uncertain production references |
| `NO_APPLICABLE_CODEMOD` | block | Production references exist but zero supported transformations |
| `ENVIRONMENT_NOT_FOUND` | block | No environments, or a requested relevant environment absent |
| `RESULTS_NOT_FINAL` | review | `results.is_final` is `false` or unreadable (`RDY-22`) |
| `SRM_UNKNOWN` | review | Valid results, total exposures ≥ 100, `srm_p_value` is `null` and no valid passing snapshot |
| `WINNER_DIFFERS_FROM_ROLLOUT` | review | Explicit `--winner` ≠ rollout variant recorded at completion (`RDY-25`) |
| `ENV_DISAGREEMENT` / `ENV_STATE_UNKNOWN` | review | Relevant environment's `served` ≠ winner (incl. `split`) / unreadable |
| `SEGMENT_OVERRIDES_PRESENT` / `SEGMENT_OVERRIDES_UNKNOWN` | review | Segment overrides exist (not compared against winner) / uninspectable |
| `IDENTITY_OVERRIDES_NOT_ENUMERATED` / `IDENTITY_OVERRIDES_PRESENT` | review | Not enumerated / count > 0 |
| `DEPENDENTS_PRESENT` / `DEPENDENCIES_UNKNOWN` | review | Other features depend on this flag / uninspectable |
| `UNCERTAIN_REFERENCES` | review | Any flag-scoped uncertain production reference (including codemod-skipped) |

Reasons aggregate details in one entry, sorted block-first then by code. Reports always carry **notes**: verified scope (`ref@commit`), `results.as_of` / `is_final`, SRM source (`live | snapshot | none`), repository-scoped `unresolved_dynamic_flag_access` limitations, and `Feature Health: not_checked` when applicable. Report text never says `"safe to delete"` or `"safe to remove"`.

### 5.3 Requirements

- **RDY-1** [P0] Experiment `not_found`, `running` (`created`/`running`/`paused`) or `unknown`, or a feature mismatch (`EXPERIMENT_FLAG_MISMATCH`), each yield `BLOCKED` with the matching reason.
- **RDY-2** [P0] Unavailable results yield `BLOCKED` (`RESULTS_UNAVAILABLE`).
- **RDY-3** [P0] `srm_p_value < 0.001` yields `BLOCKED` (`SRM_FAILED`); `null` with valid payload and exposures ≥ 100 yields `SRM_UNKNOWN` (acknowledgeable) unless `RDY-23` applies; corrupt/missing payload yields `RESULTS_UNAVAILABLE`.
- **RDY-4** [P0] Protected flags (three reserved tag names, case-insensitive, `is_permanent: true`, or unreadable/unresolved tag metadata) yield `BLOCKED`.
- **RDY-5** [P0] Missing or invalid winner yields `BLOCKED`, including a boolean winner on a variant experiment.
- **RDY-6** [P1] Explicitly unhealthy Feature Health yields `BLOCKED`; unavailable health is reported as `not_checked` and never passes silently as healthy.
- **RDY-7** [P0] Archived flag yields `BLOCKED`.
- **RDY-8** [P0] Zero supported and zero flag-scoped uncertain references yields `NO_CODE_REFERENCES`; uncertain-only yields `NO_APPLICABLE_CODEMOD`.
- **RDY-9** [P0] No environments, or a requested relevant environment missing, yields `ENVIRONMENT_NOT_FOUND`.
- **RDY-10** [P0] An environment not serving the winner (incl. `split`) or unreadable yields review reasons; `relevantEnvironments` limits the check.
- **RDY-11** [P0] Present or uninspectable segment overrides yield review reasons.
- **RDY-12** [P0] Identity overrides not enumerated / present yield review reasons; enumerated-zero contributes nothing.
- **RDY-13** [P0] Dependents present / dependencies unknown yield review reasons.
- **RDY-14** [P0] Flag-specific uncertain references yield `UNCERTAIN_REFERENCES`; repository-scoped dynamic findings appear in notes only.
- **RDY-15** [P0] Insufficient or unreadable sample yields `BLOCKED`.
- **RDY-16** [P0] Acknowledgement: all review reasons acknowledged → `READY_AFTER_MANUAL_REVIEW`; some → `NEEDS_REVIEW`; block reasons are never acknowledgeable.
- **RDY-17** [P0] `READY_FOR_CODEMOD` only with zero reasons, and reachable when every check passes.
- **RDY-18** [P0] Fail-closed property: evidence containing any unknown/unenumerated token never yields `READY_FOR_CODEMOD`.
- **RDY-19** [P0] Monotonicity: worsening evidence never improves the rank; acknowledging never worsens it nor lifts a block.
- **RDY-20** [P0] Deterministic; input not mutated.
- **RDY-21** [P0] Reports include verified-scope note, `as_of` freshness when available, SRM source, and never use `"safe to delete"` / `"safe to remove"`.
- **RDY-22** [P0] `results.is_final === false` yields `RESULTS_NOT_FINAL` (`review`); `is_final` unreadable yields the same reason.
- **RDY-23** [P0] SRM continuity: live `srm_p_value` null + a valid snapshot (`SNP-2`) with `p >= 0.001` → no `SRM_UNKNOWN`, note `SRM source: snapshot`. A live non-null value always wins. A snapshot with `p < 0.001` yields `SRM_FAILED` even when live is `null`.
- **RDY-24** [P1] When SRM is unavailable, a FlagGrad-derived chi-square from recorded exposures and allocation (if recorded) is shown as an informational note only; it never removes a review reason.
- **RDY-25** [P0] An explicit `--winner` that differs from the rollout variant recorded at completion yields `WINNER_DIFFERS_FROM_ROLLOUT` (`review`).

---

## 6. Winner model (`src/winner.ts`)

```ts
export type Winner =
  | { kind: "boolean"; enabled: boolean }
  | { kind: "variant"; key: string; value: string | number | boolean };
```

- `--winner on` / `--winner off` → boolean winner `{ kind: "boolean", enabled: true | false }`
- `--winner control` → control variation `{ kind: "variant", key: controlKey, value: controlValue }`
- `--winner rollout` → rollout decision/variant recorded by Flagsmith at experiment completion
- `--winner <VARIATION_KEY>` → looked up among flag's variations (`key` → served `value`)

- **WIN-1** [P0] A variant winner carries both `key` and served `value`; `variant_ternary` compares code literals against `value` (tested with `key: "variant_b", value: "B"`).
- **WIN-2** [P0] `--winner rollout` uses Flagsmith's recorded rollout decision/variant; if none is recorded → `WINNER_MISSING`. `control`, `on`, `off` resolve per table.
- **WIN-3** [P0] A valid variation key whose served value cannot be determined yields `BLOCKED` (`WINNER_VALUE_UNKNOWN`).
- **WIN-4** [P0] A `variant_ternary` literal equal to no known variation value is reported uncertain (`literal_matches_no_variant`) and never transformed.
- **WIN-5** [P1] Number and boolean literals are supported when variation values are typed; a literal whose type differs from the variation value type is uncertain (`literal_type_mismatch`).

---

## 7. Evidence continuity: snapshots (`src/snapshot.ts`)

Observed on live Flagsmith `v2.295.2`: once completion sets the environment default to 100% winner, `srm_p_value` becomes `null` even after a post-completion `results/refresh/`. `experiment snapshot` records Flagsmith's own values while still live:

```jsonc
{
  "version": 1,
  "instance": { "apiUrl": "http://localhost:8000", "organisationId": "1", "projectId": "1", "environmentId": "2" },
  "experimentId": "42",
  "capturedAt": "<deps.now()>",
  "results": { "asOf": "…", "isFinal": false, "srmPValue": 0.43, "exposures": { "control": 500, "B": 520 } },
  "contentHash": "<sha256 of canonical JSON without contentHash>"
}
```

Default location: `.flaggrad/evidence/<experimentId>.json`.

- **SNP-1** [P0] `experiment snapshot <id> --environment <key>` is read-only against Flagsmith, writes the schema above, contains no credentials, and is deterministic for identical inputs and clock.
- **SNP-2** [P0] A snapshot is valid only if its `contentHash` is intact and its `instance` (`apiUrl`, `organisationId`, `projectId`) and `experimentId` match the current run; otherwise it is ignored with a note (never hiding live evidence).
- **SNP-3** [P0] A valid snapshot with `srmPValue < 0.001` keeps the decision `BLOCKED` (`SRM_FAILED`) even when live SRM is `null`; a snapshot with `srmPValue: null` has no effect.

---

## 8. Scanner (`src/scanner.ts`)

`scanSources(files, { flagKey, methods?, receivers?, variantValues?, variantKeys?, strictReceivers? })` is pure. Default read methods (`A9`): boolean `hasFeature`, `isFeatureEnabled`; value `getValue`, `getFeatureValue`; experiment `getExperimentFlag`, `useExperiment`; exposure `trackExposureEvent`; conversion `trackEvent`. Default receiver matching is receiver-agnostic (documented false-positive risk); `receivers` restricts it; `strictReceivers` (`SCN-15`) requires Flagsmith SDK import provenance.

### 8.1 Supported references (Flagsmith feature + Experiment SDK shapes)
1. **Boolean branch:** `boolean_if` (`if (R.hasFeature("key")) {…} [else …]`, `if (flag?.enabled) {…}`) and `boolean_ternary` (`R.hasFeature("key") ? X : Y`, `flag?.enabled ? X : Y`).
2. **Variant equality ternary:** `variant_ternary` (`R.getValue("key") === "lit" ? X : Y`, `getExperimentFlag("key")?.value === "lit" ? X : Y`, `useExperiment("key")?.value === "lit" ? X : Y`, bound `const flag = ...; flag?.value === "lit" ? X : Y`, `flag?.variant === "key" ? X : Y`, and `!==`).
3. **Experiment binding & exposure cleanup:** `exposure_tracking` (statement `trackExposureEvent("key", …)`) and `experiment_binding` (single-declarator `const flag = [await] getExperimentFlag("key") | useExperiment("key")` when 100% of in-scope usages of `flag` are eliminated). `trackEvent("event", …)` conversion calls are recorded in `conversionRefs` / `plan.conversionEvents` and left untouched.

### 8.2 Requirements

- **SCN-1** [P0] Boolean reads in `if` and ternary conditions are supported with file and 1-based line.
- **SCN-2** [P0] Variant equality ternaries (`===`, `!==`) are supported and record literal and operator.
- **SCN-3** [P0] Keys match exactly (`new_checkout_v2`, `old_new_checkout` ≠ `new_checkout`).
- **SCN-4** [P0] Non-literal-key reads are repository-scoped `unresolved_dynamic_flag_access`; flag-scoped `dynamic_key` only when proven to involve the flag.
- **SCN-5** [P0] Negated, compound, bare-value and early-return shapes are uncertain with specific reasons.
- **SCN-6** [P0] `useFlags([...])` containing the key is `react_hook`.
- **SCN-7** [P0] Any other string literal equal to the key is `unclassified_literal`.
- **SCN-8** [P0] References in test files (`tests/`, `__tests__/`, `*.test.*`, `*.spec.*`) are reported separately in `testRefs`.
- **SCN-9** [P0] `node_modules`, `dist`, `build`, `coverage`, `.git` are ignored; AST scanning covers `.ts .tsx .js .jsx .mjs .cjs`; other text files can only yield text mentions.
- **SCN-10** [P0] Mentions in comments or non-source text files are `textMentions`, never references.
- **SCN-11** [P0] Line numbers are correct for CRLF files and non-ASCII content.
- **SCN-12** [P0] A file containing the key that cannot be parsed is `unparseable_file`, never skipped.
- **SCN-13** [P1] A same-file `const` string binding used as the key resolves to a supported reference.
- **SCN-14** [P1] Early-return guards (`if (flag) { return A } return B`) become supported references (proven by `vm` differential tests).
- **SCN-15** [P1] With `strictReceivers`, references lacking Flagsmith SDK import provenance (and not matching configured receivers) are `unverified_receiver`.
- **SCN-16** [P1] Staged alias resolution: `const { hasFeature } = flagsmith` and same-file wrappers resolve or fail closed to uncertain; cross-file wrappers never guessed.
- **SCN-17** [P0] Official Flagsmith Experiment SDK calls (`getExperimentFlag("key")`, React `useExperiment("key")`) — both inline (`?.value`, `?.variant`, `?.enabled`) and single-scope `const flag = ...` bindings — resolve to supported references when all in-scope usages of the binding are handled cleanly, or fail closed to `uncertain`.
- **SCN-18** [P0] `trackExposureEvent("key", ...)` statement calls resolve as `exposure_tracking` (failing closed if non-statement), while `trackEvent(...)` conversion calls are captured in `conversionRefs` and never flagged uncertain or mutated.

---

## 9. Codemod (`src/codemod.ts`)

`applyCodemod({ file, flagKey, winner })` → `{ output, changed, applied[], skipped[] }`. Edits are source-range replacements, keeping untouched text byte-identical.

- **CMD-1** [P0] `boolean_if` keeps the right side for both winners, including no-`else`, preserving lexical scope when declarations exist.
- **CMD-2** [P0] `boolean_ternary` keeps the right side for both winners.
- **CMD-3** [P0] `(Δ v2)` `variant_ternary` handles `===`/`!==` comparing literals against `winner.value` (not `winner.key`).
- **CMD-4** [P0] Winner/pattern kind mismatch leaves code unchanged and reports `winner_kind_mismatch` in `skipped`.
- **CMD-5** [P0] Uncertain shapes are never modified.
- **CMD-6** [P0] Text outside edited ranges is byte-identical; CRLF and indentation preserved.
- **CMD-7** [P0] Output always parses.
- **CMD-8** [P0] Idempotent (`apply(apply(x)) === apply(x)`).
- **CMD-9** [P0] `(Δ v2)` Semantic equivalence: original code run with a client serving the winner behaves identically to transformed code across all golden cases (including `key ≠ value` and lexical scope collisions).
- **CMD-10** [P0] Multiple occurrences all transform; other flags untouched.
- **CMD-11** [P0] Imports and unrelated statements untouched.
- **CMD-12** [P0] JSX expression containers unwrap cleanly.
- **CMD-13** [P0] Comments follow the kept branch.
- **CMD-14** [P0] `else if` chains work for both winners.
- **CMD-15** [P0] `getExperimentFlag` / `useExperiment` transforms keep `flag?.value` (`winner.value`), `flag?.variant` (`winner.key`), and `flag?.enabled`, removing the `const flag = ...` binding only when every usage in scope is transformed (preserving bindings when skipped/uncertain).
- **CMD-16** [P0] `trackExposureEvent("key", ...)` statements are cleanly removed on graduation; `trackEvent(...)` calls remain byte-identical in source and are listed in `plan.conversionEvents`.

---

## 10. Plan, approval, apply, verify

### 10.1 Plan file (`graduation-plan.json`, version `2`)
Contains: `version: 2`, `instance: { apiUrl, organisationId, projectId, environmentId }` (identifier, never an SDK/API key), `flag`, `experimentId`, `environment`, `winner: Winner`, `decision`, `reasons`, `unverified`, `srmSource: "live" | "snapshot" | "none"`, `evidenceHash`, `repo: { commit, dirty }`, `files`, `affectedTests`, `createdAt`, `expiresAt` (`createdAt + ttlHours`), `planHash`. Approval token = first 12 hex characters of `planHash`. Default TTL = `24` h (`--ttl <hours>`).

### 10.2 Apply & Verify protocol
`plan apply <file> --approve <token> [--verify "<command>"] [--verify-timeout <s>]`:
1. Preflight without writing: plan hash intact, token matches, not expired (`now <= expiresAt`), decision `READY_*`, re-fetched Flagsmith evidence matches `evidenceHash`, HEAD unchanged, working tree clean, every file still at `beforeSha256`.
2. Snapshot originals (content + mode); stage and atomically rename each file; any write failure restores all.
3. If `--verify`: parse argv (rejecting shell metacharacters `&&`, `||`, `|`, `;`, `>`, `<` with exit `2`), run via `execFile` (`no shell`, `cwd = repo root`, sanitized env excluding `FLAGSMITH_*` and `*KEY*|*TOKEN*|*SECRET*|*PASSWORD*`, default timeout `600s`).
4. On non-zero verify exit or timeout: restore every modified file byte-for-byte (and original mode), exit `15` with redacted/truncated (≤ 40 lines) output tail.
5. Apply never calls a Flagsmith mutating endpoint and never archives.

### 10.3 Requirements

- **PLN-1** [P0] `(Δ v2)` Plan has schema v2 fields (incl. `instance.environmentId`, `srmSource`, `createdAt`, `expiresAt`) and `planHash` equals recomputed canonical hash; deterministic for fixed inputs/clock.
- **PLN-2** [P0] `(Δ v2)` Any modification (files, decision, reasons, instance, winner, expiry) → `PLAN_TAMPERED`.
- **PLN-3** [P0] Token required: missing → `APPROVAL_MISSING`; wrong → `APPROVAL_MISMATCH`.
- **PLN-4** [P0] Changed Flagsmith evidence or instance/project → `FLAGSMITH_DRIFT`.
- **PLN-5** [P0] Changed HEAD, changed file content, or dirty tree → `REPO_COMMIT_CHANGED` / `FILE_CHANGED` / `REPO_DIRTY`.
- **PLN-6** [P0] `evidenceHash` ignores `fetchedAt` and key order; changes with any environment's served value or instance/project identity.
- **PLN-7** [P0] No plan from a `BLOCKED` report; a `NEEDS_REVIEW` plan exists but is refused as `NOT_READY`.
- **PLN-8** [P0] `(Δ v2)` Plans and decision records record acknowledged reasons, unverified assumptions, SRM source, verified commit, revert instructions, and winner (`key` & `value`), deterministically.
- **PLN-9** [P0] Multi-file write stages and rolls back every file on any failure, leaving files and permissions byte-identical afterwards.
- **PLN-10** [P0] Apply never calls a mutating Flagsmith endpoint.
- **PLN-11** [P0] Plans expire: applying after `expiresAt` (using injected clock) → `PLAN_EXPIRED` (exit `12`); `--ttl` is honored.
- **VER-1** [P0] `--verify` runs after writing; non-zero exit or timeout restores all files byte-for-byte and exits `15` with redacted, ≤ 40-line output tail.
- **VER-2** [P0] Verification process never receives `FLAGSMITH_*` or `*KEY*|*TOKEN*|*SECRET*|*PASSWORD*` env vars; shell operators are rejected (exit `2`).
- **VER-3** [P1] Optional TypeScript delta (`before`/`after` `tsc --noEmit` counts) reported in decision record.
- **VER-4** [P1] `newlyUnusedSymbols` hints listed in plan and never modified.

---

## 11. Archive (`src/archive.ts`) and Workspace

Check order: repository verified → not protected → not already archived → zero references at `--ref` → deployment confirmed. Never claims other repositories/clients were verified.

- **ARC-1** [P0] Refused without `--confirm-deployed` (`DEPLOY_NOT_CONFIRMED`).
- **ARC-2** [P0] Refused while any production or test reference (supported or uncertain) remains (`REFERENCES_REMAIN`).
- **ARC-3** [P0] Text mentions alone warn, never block.
- **ARC-4** [P0] Protected flags (or unknown tag metadata) refused (`PROTECTED_FLAG`, fresh check before mutation).
- **ARC-5** [P0] Already-archived flags refused (`ALREADY_ARCHIVED`, fresh check before mutation).
- **ARC-6** [P0] Output records verified ref, commit SHA, files scanned and scope limitation.
- **ARC-7** [P0] Scan reads content at `--ref`, not working tree.
- **ARC-8** [P0] No scannable repository → `NO_REPOSITORY_VERIFIED`.
- **ARC-9** [P0] Exactly one mutating call on success; zero on refusal and `--dry-run`.
- **WSP-1** [P1] Workspace manifest (`flaggrad.workspace.json`) makes `archive` verify every listed repo at its ref.
- **WSP-2** [P1] Missing/invalid required repository → `REPOSITORY_UNAVAILABLE`.
- **WSP-3** [P1] Output separates verified repositories from unconfigured scope; `candidates` and `ci` accept manifest.

---

## 12. CLI surface & token budgets

```text
flaggrad doctor [--environment <key>] [--repo <path>] [--json]
flaggrad experiment inspect  <experimentId> --environment <key> [--json]
flaggrad experiment snapshot <experimentId> --environment <key> [--out <file>] [--json]
flaggrad candidates --environment <key> [--all] [--workspace <manifest>] [--repo <path>] [--json]
flaggrad graduate <flag> --experiment <id> --environment <key> --winner <on|off|control|rollout|VARIATION_KEY>
                  [--environments a,b] [--ack CODE,CODE] [--snapshot <file>] [--out plan.json] [--ttl <hours>]
                  [--dry-run] [--include-diff] [--repo <path>] [--json]
flaggrad plan apply  <plan.json> --approve <token> [--verify "<cmd>"] [--verify-timeout <s>] [--repo <path>] [--json]
flaggrad plan report <plan.json> --html <out.html> [--repo <path>] [--json]
flaggrad archive <flag> --ref <ref> [--confirm-deployed] [--dry-run] [--workspace <manifest>] [--repo <path>] [--json]
```

**Exit codes (Δ v2):** `0` ok · `2` usage · `10` BLOCKED · `11` NEEDS_REVIEW / `NOT_READY` · `12` plan stale/expired · `13` archive refused · `14` approval invalid · `15` verify failed (files restored) · `16` doctor failed · `17` ci findings · `20` Flagsmith error.

- **CLI-1** [P0] `(Δ v2)` Exit codes follow the table above for every outcome (adds `15`, `16`, `17`).
- **CLI-2** [P0] `--json` always contains `ok`, `command`, `exitCode`; failures contain `error.code` and `error.message`.
- **CLI-3** [P0] `--dry-run` writes no files and makes no mutating Flagsmith call.
- **CLI-4** [P0] Read-only by default: `graduate` without `--out` writes nothing; `archive` without `--confirm-deployed` archives nothing.
- **CLI-5** [P0] Unknown commands/flags and missing arguments exit `2` with usage.
- **CLI-6** [P0] Flagsmith failures exit `20` with a typed code, no stack trace, secrets redacted.
- **CLI-7** [P0] `--winner` is required; resolves per §6.
- **TOK-1** [P0] `graduate --json` ≤ `3,000` characters and `experiment inspect --json` ≤ `1,500` characters for reference scenario.
- **TOK-2** [P0] Diffs only with `--include-diff`; raw API payloads never.
- **TOK-3** [P1] `candidates --json` ≤ `2,000` characters for five experiments.

---

## 13. Commands added in v2

### 13.1 `doctor`
Checks (`pass | warn | fail` with actionable hint): `cli.version`, `cli.auth` (names of expected credential vars & set/unset state — never values), `api.reachable`, `project.access`, `git.available`, `git.repo`, `git.clean`, `node.version`.
- **DOC-1** [P0] Every check returns status and actionable hint; overall exit `16` if any check is `fail`.
- **DOC-2** [P0] `doctor` is read-only and never mutates Flagsmith or the repo.
- **DOC-3** [P0] Credential values never appear in output; only variable names and set/unset state.
- **DOC-4** [P1] Warns when CLI or Flagsmith versions differ from tested table (`CLI 2.0.0`, `Flagsmith 2.295.x`).
- **DOC-5** [P0] Reports whether Experimentation has a warehouse connection (`A12`, `GET /api/v1/environments/<key>/warehouse-connections/`).

### 13.2 `candidates`
Lists completed experiments (`A11`) with per-experiment flag, rollout variant, reference counts (`supported`, `uncertain`, `test`), and classification state (`archived_but_referenced` hazards first, `ready_to_graduate`, `graduated_pending_archive`, `protected`, `done`). Running experiments included only with `--all`.
- **CND-1** [P0] Lists completed experiments with state classification and hazard-first ordering.
- **CND-2** [P0] Read-only: writes no files and makes no mutating Flagsmith calls.
- **CND-3** [P0] If the experiments list endpoint fails/is unavailable, returns typed `API_ERROR`; never infers a list.

### 13.3 `plan report` (`src/report.ts`)
Static offline self-contained HTML review document generated from a verified graduation plan.
- **RPT-1** [P0] Output is a single self-contained HTML file with zero external network requests or required external scripts; deterministic for identical plan/diffs.
- **RPT-2** [P0] Every dynamic value (including source code in diffs) is HTML-escaped so `<script>` / HTML injection renders harmlessly as text.
- **RPT-3** [P0] Report contains no credentials or environment SDK keys.
- **RPT-4** [P0] A tampered plan (`planHash` mismatch) is refused, not rendered.

### 13.4 Ring 3 Stretch Commands (gated `[P1]`)
- **CIX-1** [P1] `ci` is advisory and read-only: reports archived flags in code, completed experiment candidates, and repo-wide dynamic limitations.
- **CIX-2** [P1] `--format github` emits escaped workflow commands; exits `17` only on `--fail-on` match.
- **CIX-3** [P1] Reusable GitHub Action (`action.yml`) wraps `ci` cleanly without mutating Flagsmith.
- **PRC-1** [P1] `pr create <plan>` creates branch and PR via `gh` with decision record body; never merges or archives.
- **PRC-2** [P1] `pr create --dry-run` prints branch, title and body and does nothing else.
- **PRC-3** [P1] Refuses expired, tampered, or dirty/drifted plan for PR creation.
- **LDG-1** [P1] Plan/apply/verify-failure/archive events append hash-chained lines to `.flaggrad/ledger.jsonl`.
- **LDG-2** [P1] `ledger verify` detects any edited, removed, or reordered ledger entry.
- **OWN-1** [P1] Decision record suggests reviewers from `CODEOWNERS` and Flagsmith feature `owners` (`A13`); suggestions only.

---

## 14. Flagsmith adapter & verified assumptions (`A1`–`A16`)

- **ADP-1** [P0] CLI invoked via argument array, no shell.
- **ADP-2** [P0] Feature names and API paths validated before spawning.
- **ADP-3** [P0] Credentials only via environment; never in argv or logs.
- **ADP-4** [P0] Failures map to typed errors (`CLI_NOT_FOUND`, `AUTH`, `RATE_LIMITED`, `TIMEOUT`, `BAD_OUTPUT`, `API_ERROR`, `INVALID_INPUT`).
- **ADP-5** [P0] Normalizers map raw payloads to evidence, failing closed cleanly without throwing.
- **ADP-6** [P0] CLI versions below `2` → `CLI_TOO_OLD`.
- **ADP-7** [P0] `(Δ v2)` Core modules (`readiness`, `winner`, `scanner`, `codemod`, `plan`, `snapshot`, `archive`, `report`, `cli`, `cliSpec`) import no adapter, `fs`, `child_process`, or network module; `GitRepo` is sole git/fs gateway, `runner.ts` sole Flagsmith process runner, `verify.ts` sole verification runner.

| ID | Assumption | Status against Live Self-Hosted Flagsmith `v2.295.2` |
|---|---|---|
| `A1`–`A10` | Core v1.1 API/CLI contracts | Captured & verified in `tests/fixtures/captured/` |
| `A11` | `GET /api/v1/environments/<env_key>/experiments/` lists experiments | **Verified (HTTP 200)** returning `{ count, results: [...] }`; captured in `experiments-list.json` |
| `A12` | `GET /api/v1/environments/<env_key>/warehouse-connections/` | **Verified (HTTP 200)**; captured in `warehouse-connections.json` |
| `A13` | Feature API includes `owners` / `group_owners` | **Verified** in `feature-api.json` (`owners: [{ id, email, first_name, last_name, uuid }]`) |
| `A14` | Variation `key` vs served `string_value`/`value`; control value | **Verified** in `feature.json` (`default_value`, `variants[].{key,value}`) & `feature-api.json` (`initial_value`, `multivariate_options[].{key,string_value,integer_value,boolean_value,type}`) |
| `A15` | Meaning of `results.is_final` | **Verified live** (`is_final` is `false` until post-completion `results/refresh/`, then becomes `true`) |
| `A16` | Post-completion `results/refresh/` vs `srm_p_value` | **Verified live** (`srm_p_value` remains `null` even after `results/refresh/` sets `is_final: true`, proving snapshots `SNP-*` are necessary) |

---

## 15. Security

- **SEC-1** [P0] Secrets redacted from errors, stdout and stderr.
- **SEC-2** [P0] `(Δ v2)` Plan files, snapshots, decision records, reports and ledger contain no environment SDK keys, emails, or credentials.
- **SEC-3** [P0] Writes outside repository root (including `..` and symlink escapes) rejected before touching disk.
- **SEC-4** [P0] `(Δ v2)` No shell execution in `src/`; `child_process` restricted to `src/flagsmith/runner.ts`, `src/repo.ts`, `src/verify.ts`.
- **SEC-5** [P0] Captured fixtures are scrubbed (env SDK keys, tokens, emails, user UUIDs replaced by placeholders) and plans store non-secret `environmentId` instead of `environmentKey`; tests scan fixtures, plans, and reports for leaked credential/email patterns.
- **SEC-6** [P0] No network code in `src/`: zero imports of `fetch`, `http`, `https`, `net`, `dgram`, `undici`, or `WebSocket`.

---

## 16. Agent Skill (`skills/flaggrad-graduate/SKILL.md`)

- **SKL-1** [P0] Valid frontmatter (`name` matches directory kebab-case, `description` 1–1024 chars).
- **SKL-2** [P0] Every `flaggrad` command in skill code blocks parses cleanly against `cliSpec`.
- **SKL-3** [P0] Two named checkpoints (`Checkpoint 1`, `Checkpoint 2`) in order; `plan apply` only after Checkpoint 1 and `--confirm-deployed` only after Checkpoint 2.
- **SKL-4** [P0] ≤ `300` lines and ≤ `2,500` estimated tokens.
- **SKL-5** [P0] No code block invokes `flagsmith feature update` directly.
- **SKL-6** [P0] Every `flaggrad` command passes `--json`.
- **SKL-7** [P0] The first command in the workflow is `flaggrad doctor --json`, and the skill states that a failing doctor check stops the job.
- **SKL-8** [P1] Skill declares requirements (`flaggrad`, `flagsmith` CLI v2+, `git`) and documents installation.
- **SKL-9** [P1] Replay telemetry script reports skill tokens, per-call CLI tokens, CLI call count, and zero direct archive calls.

---

## 17. Demo scenarios

- **DEM-1** [P0] Dev and Prod disagree: `graduate` exits `11` (`NEEDS_REVIEW`, `ENV_DISAGREEMENT`); `plan apply` refused (exit `11`).
- **DEM-2** [P0] Protected flag: `graduate` exits `10` with no plan; `archive` refused (`PROTECTED_FLAG`).
- **DEM-3** [P0] `(Δ v2)` Happy path with acknowledgements: `graduate --ack ... --out` → approved `plan apply --verify "<cmd>"` rewrites code & verifies → commit → `archive` refused until references removed on `--ref` and deployed → one mutating archive call.
- **DEM-4** [P0] Loser / control: `--winner control` strips the treatment branch and retains the control branch; `vm` equivalence holds.
- **DEM-5** [P0] SRM-failed refusal: `srm_p_value < 0.001` exits `10` (`SRM_FAILED`), produces no plan, cannot be acknowledged.
- **DEM-6** [P0] Snapshot-backed happy path: `experiment snapshot` taken before completion allows later `graduate` without `--ack SRM_UNKNOWN` (`srmSource: "snapshot"`).
- **DEM-7** [P0] Verify failure rollback: `plan apply --verify` with failing command exits `15`, restores every modified file byte-for-byte, and makes zero Flagsmith mutations.

---

## 18. Fixtures, release gates & release hygiene

- **FIX-1** [P0] Every Flagsmith fixture declares `_meta.provenance` (`assumed` | `captured`).
- **FIX-2** [P0] With `FLAGGRAD_REQUIRE_CAPTURED=1`, zero fixtures may be `assumed`.
- **E2E-1** [P0] Gate: `flagsmith` CLI is v2+ and supports `feature update --archive`, `flag get`, and `api`.
- **E2E-2** [P0] Gate: complete scrubbed captured bundle exists in `tests/fixtures/captured/` (including `experiments-list.json` for `A11` and `environments.json`).
- **E2E-3** [P0] Gate: `experiment inspect` against live instance returns normalized completed experiment.
- **E2E-4** [P0] Gate: `graduate --dry-run` against live instance reaches non-`BLOCKED` decision.
- **TRC-1** [P0] Every spec requirement has at least one mapped test (P0: non-`todo`).
- **REL-1** [P0] `npm run verify:quickstart` (documented in `README.md`) validates clean-checkout build, doctor, and `DEM-*` smoke workflow exiting `0`.
- **REL-2** [P0] `LICENSE` (MIT), `README.md` (quickstart, supported-patterns table, limitations, tested versions), `CONTRIBUTING.md`, `SECURITY.md` all exist.
- **REL-3** [P0] `docker-compose.yml` pins Flagsmith image to tested `v2.295.2` (`2.295.x`); tested-versions table matches what `doctor` checks.
- **REL-4** [P0] GitHub Actions CI workflow (`.github/workflows/ci.yml`) runs typecheck and unit/integration suites on push and pull request.
- **REL-5** [P0] Automated consistency test fails if `README.md` claims any unsupported pattern (`negated`, `getBoolean`, `.enabled`, loose `==`/`!=`) or omits a supported AST category (`boolean_if`, `boolean_ternary`, `variant_ternary`).

---

## 19. Verification Plan

Four-layer test harness extended cleanly:
- **Core + Properties + Differential VM (`tests/readiness.test.ts`, `tests/codemod.test.ts`, `tests/winner-and-snapshot.test.ts`)**: tests `WIN-1..4`, `key ≠ value` differential execution (`DEM-4`), `fast-check` readiness monotonicity (`RDY-22/23/25`) and snapshot integrity (`SNP-1..3`).
- **Gateway & Verification (`tests/plan-and-repo.test.ts`, `tests/verify.test.ts`)**: injected clock expiry (`PLN-11`), failure injection rollback (`PLN-9`), shell-operator refusal + env scrubbing + restore on fail (`VER-1/2`, `DEM-7`).
- **v2 Commands (`tests/doctor.test.ts`, `tests/candidates.test.ts`, `tests/report.test.ts`)**: read-only safety, actionable diagnostics, hazard-first candidate sorting, HTML escaping fuzz (`RPT-2`).
- **Security, Hygiene & Skill (`tests/static-guardrails.test.ts`, `tests/release-hygiene.test.ts`, `tests/skill-and-traceability.test.ts`)**: `SEC-5` secret/fixture scan, `SEC-6` no network imports in `src/`, `REL-1..5`, `SKL-7`.
- **Ring 3 (`[P1]`)**: `it.todo` placeholders maintaining 100% `TRC-1` spec-to-test traceability.

---

## 20. New & Changed Requirement IDs in v2.0

New IDs: `RDY-22`, `RDY-23`, `RDY-24`, `RDY-25`, `WIN-1`..`WIN-5`, `SNP-1`..`SNP-3`, `PLN-11`, `VER-1`..`VER-4`, `DOC-1`..`DOC-5`, `CND-1`..`CND-3`, `RPT-1`..`RPT-4`, `CIX-1`..`CIX-3`, `PRC-1`..`PRC-3`, `LDG-1`..`LDG-2`, `WSP-1`..`WSP-3`, `OWN-1`, `SCN-15`, `SCN-16`, `SCN-17`, `SCN-18`, `CMD-15`, `CMD-16`, `SEC-5`, `SEC-6`, `SKL-7`..`SKL-9`, `DEM-4`..`DEM-7`, `REL-1`..`REL-5`, `TOK-3`.
Changed from v1.1: `CLI-1`, `PLN-1`, `PLN-2`, `PLN-8`, `SEC-2`, `SEC-4`, `ADP-7`, `CMD-3`, `CMD-9`, `DEM-3`, `§5.2`, `§16`.
