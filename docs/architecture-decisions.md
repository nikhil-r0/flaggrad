# Architecture Decisions & Spec Evolution (`v1` → `v1.1`)

This document tracks the critical engineering corrections applied between the initial `v1` freeze and `v1.1` (after spec review and live Flagsmith `v2.295.2` / CLI `v2.0.0` verification).

| Area | `v1` Issue | `v1.1` Resolution |
|---|---|---|
| **Environment state CLI** | Used `feature get` (project-level) for env state | Use `flagsmith flag get <feature> -e <sdk_key> --json` for per-env served state & override counts; supplement `feature get` with `api/v1/projects/<id>/features/<fid>/` + `tags/` because `feature get` strips `tags` and `is_archived`. |
| **Self-hosted CLI auth** | Assumed `FLAGSMITH_API_KEY` everywhere | Support host-scoped `FLAGSMITH_API_KEY_<host>_<port>` (required by CLI `v2.0.0` for non-`api.flagsmith.com` URLs). |
| **Feature Health priority** | `P1` in scope table vs `P0` in `RDY-6` | Aligned to `P1`: blocks (`HEALTH_UNHEALTHY`) if explicitly unhealthy; otherwise recorded as `not_checked` / checked via `feature-health/events/`. |
| **Statistical gate** | `SAMPLE_INSUFFICIENT` and `SRM_UNKNOWN` were both `review` | `SRM_FAILED`, `SAMPLE_INSUFFICIENT`, `SAMPLE_UNKNOWN`, and corrupt/missing results are **`BLOCKED`**. `SRM_UNKNOWN` (`srm_p_value: null` with valid payload & `>= 100` exposures, observed on Flagsmith `2.295.2` post-rollout) is `NEEDS_REVIEW` (`--ack SRM_UNKNOWN`). |
| **Dynamic-key scanner** | Flagged every repo dynamic call as `UNCERTAIN_REFERENCES` for any flag | Split into `repository`-scoped `unresolved_dynamic_flag_access` (notes/limitations) and `flag`-scoped `dynamic_key` (triggers `UNCERTAIN_REFERENCES`). |
| **Codemod scope safety** | Unwrapped `if` block statements directly into outer scope | Preserve lexical scope via `{ ... }` when kept block contains `const`/`let`/`class`/`function` declarations; align exact pattern count to two categories (`boolean_if`/`boolean_ternary` and `variant_ternary`). |
| **No-op graduations** | Uncertain-only files could pass through without codemods | Added `NO_APPLICABLE_CODEMOD` (`block`) when zero supported transformations exist. |
| **Archive call count** | Claimed "exactly one Flagsmith call" despite pre-checks | Clarified: multiple read calls immediately before mutation + **exactly one mutating call** (`feature update --archive`) on success, zero on refusal/`--dry-run`. |
| **Plan binding & atomicity** | `planHash` didn't bind instance/project; atomic write unspecified | Bind `instance` (`apiUrl`, `organisationId`, `projectId`, `environmentKey`) into `evidenceHash`/`planHash`; stage writes and roll back all modified files on partial failure (`PLN-9`). |
| **Process gateways** | `repo.ts` git usage vs single `child_process` rule | `src/flagsmith/runner.ts` is the sole Flagsmith CLI runner; `src/repo.ts` (`GitRepo`) is the sole Git/fs gateway (`execFile` without shell); core remains 100% pure. |
