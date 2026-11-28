# Live Flagsmith Run & Integration Findings

This document records everything observed while running **FlagGrad**'s Flagsmith integration against a live, self-hosted Flagsmith instance (`v2.295.2`) using the official `flagsmith` CLI (`v2.0.0`).

---

## 1. Environment Details

- **Self-hosted stack:** `flagsmith/docker-compose.yml` (`postgres:15.5-alpine`, `flagsmith` API+UI on `http://localhost:8000`, `flagsmith-task-processor` on `http://localhost:8001`).
- **API version header:** `Flagsmith-Version: 2.295.2`
- **Official CLI version:** `flagsmith v2.0.0` (`/home/home/.local/bin/flagsmith`)
- **Non-secret seeded IDs (for local E2E reproduction):**
  - Organisation: `1` (`FlagGrad Org`)
  - Project: `1` (`FlagGrad Demo`)
  - Environments (local Docker client-side env keys): `Development` (`ConfXg6L4TVgv3Fgmnum2v`), `Production` (`Qc5m7bw7NjVmdzsNnNpaF5`)
  - Features:
    - `checkout_variant` (id `1`, `MULTIVARIATE`, experiment `1` & `2`)
    - `protected_checkout` (id `2`, `STANDARD`, tag `permanent` id `1` with `is_permanent: true`)
    - `checkout_v3` (id `3`, `MULTIVARIATE`, variant `B` id `2`, experiment `3` `completed` with `rollout_decision: "variant"`, `rollout_variant: 2`)
  - Metric: `checkout_completed` (id `1`, `occurrence`, `up`, `definition: { "version": 1, "event": "checkout_completed" }`)

---

## 2. Live API & Setup Quirks Discovered

1. **Project creation does not create default environments via REST:**
   - `POST /api/v1/projects/` returns an empty environment list until `POST /api/v1/environments/` is called explicitly for `Development` and `Production`.
2. **Multivariate variant `key` is read-only during feature creation:**
   - `POST /api/v1/projects/<id>/features/` uses `NestedMultivariateFeatureOptionSerializer`, which marks `key` as `read_only`.
   - Creating a feature with `multivariate_options` produces `"key": null` (which later causes Flagsmith's backend SRM calculator to emit `srm.unkeyed_variant` and return `srm_p_value: null`).
   - You **must** `PATCH /api/v1/projects/<id>/features/<fid>/mv-options/<vid>/` to set `key` (e.g., `"B"`).
3. **Self-hosted event storage requires a Flagsmith Database `WarehouseConnection`:**
   - Even with `EXPERIMENTATION_ENABLED: 'true'` in Docker Compose, `POST /api/v1/events/` returns `404` (`"This environment does not store events in Flagsmith."`) until you create a `WarehouseConnection` with:
     ```json
     { "warehouse_type": "postgres", "config": { "source": "flagsmith_database" } }
     ```
4. **Metric `definition` requires a schema version:**
   - `POST /api/v1/environments/<env_key>/experiment-metrics/` (note: URL is `/experiment-metrics/`, not `/metrics/`) requires:
     ```json
     { "version": 1, "event": "checkout_completed" }
     ```
5. **`experiment_rollout` value type names differ from `multivariate_options`:**
   - `multivariate_options[].type` uses `"unicode"`, whereas `experiment_rollout.feature_state_value.type` requires `"string" | "integer" | "boolean"`.
6. **Results refresh rate limit:**
   - `POST .../experiments/<id>/results/refresh/` enforces a **5-minute minimum interval** (`RESULTS_REFRESH_MIN_INTERVAL = 5 minutes`) and returns `429 Throttled` on repeat calls within that window.
   - In Flagsmith `2.295.2`, completing an experiment does **not** automatically trigger a post-completion results refresh (`is_final` remains `false` if the latest `as_of` predates `ended_at`). (Note: Flagsmith `main` has a newer commit `#9140` adding `_compute_final_results` on `complete/`.)

---

## 3. Critical CLI & Payload Findings

### A. Host-Scoped Credentials in Flagsmith CLI v2.0.0
When `--api-url` is not `https://api.flagsmith.com`, the official CLI rejects `FLAGSMITH_API_KEY`:
```text
Error: FLAGSMITH_API_KEY is set, but ignored for http://localhost:8000
Credentials are host-scoped away from api.flagsmith.com — set FLAGSMITH_API_KEY_localhost_8000 instead.
```
**Impact on FlagGrad:** `FlagsmithCli` must derive the host-scoped environment variable name (`FLAGSMITH_API_KEY_<host>_<port>`) for self-hosted URLs, and `SEC-1` redaction must scrub all `FLAGSMITH_API_KEY*` environment variables.

### B. `flagsmith feature get` Strips `tags` and `is_archived`
Live output from `flagsmith feature get protected_checkout --json`:
```json
{ "id": 2, "name": "protected_checkout", "type": "standard", "default_value": null, "enabled": false }
```
It omits `tags`, `is_archived`, `num_segment_overrides`, `num_identity_overrides`, and `is_num_identity_overrides_complete`.
**Fix:** Fetch `flagsmith api api/v1/projects/<project_id>/features/<feature_id>/ --json` and `flagsmith api api/v1/projects/<project_id>/tags/ --json` alongside `feature get` / `feature list --include-archived`.

### C. `flagsmith flag get` Provides Per-Environment State & Override Counts
Live output from `flagsmith flag get checkout_v3 -e <sdk_key> --json` includes:
- `enabled`, `value`, `variants[].weight` (e.g., `Prod` has `weight: 100` on `B`; `Dev` still has `weight: 50` on `B` → real `ENV_DISAGREEMENT`!)
- `segment_overrides` (integer count)
- `identity_overrides` (integer count — `0` lets FlagGrad treat identity overrides as `enumerated: 0`!)

### D. `srm_p_value: null` on Completed Experiments in Flagsmith 2.295.2
Live captured results for Experiment `3` (`100` `control` with `20` conversions vs `100` `B` with `45` conversions):
- `lift`: `1.25` (`+125%`), `ci_low`: `0.237`, `ci_high`: `2.263`, `chance_to_win`: `0.9922`
- `srm_p_value`: `null`

Why? Flagsmith's `_expected_variant_shares` reads the environment default `FeatureState` (not the experiment rollout segment override). Once the experiment completes and rolls out `100%` to variant `B`, `control` has `0%` expected share, causing `srm_p_value()` to return `None`.
**Impact on FlagGrad:**
- `srm_p_value < 0.001` → `SRM_FAILED` (`BLOCKED`).
- Corrupt/missing `results` or `payload` → `RESULTS_UNAVAILABLE` (`BLOCKED`).
- `srm_p_value === null` on an otherwise valid `payload` with total exposures `>= 100` → `SRM_UNKNOWN` (`NEEDS_REVIEW`, acknowledgeable via `--ack SRM_UNKNOWN`).

---

## 4. Captured Integration Bundle (`tests/fixtures/captured/`)

| File | CLI Command | Purpose |
|---|---|---|
| `experiment.json` | `flagsmith api api/v1/environments/.../experiments/3/ --json` | Completed experiment metadata & rollout decision |
| `experiment-results.json` | `flagsmith api api/v1/environments/.../experiments/3/results/ --json` | Real Bayesian metrics (`n=100`, `lift=1.25`, `srm_p_value=null`, `as_of`) |
| `feature.json` | `flagsmith feature get checkout_v3 --json` | Project feature + variants (CLI view) |
| `feature-protected.json` | `flagsmith feature get protected_checkout --json` | Proves CLI strips `tags` |
| `feature-list.json` | `flagsmith feature list --include-archived --json` | Project feature list |
| `feature-api.json` | `flagsmith api api/v1/projects/1/features/3/ --json` | Full feature payload with `tags`, `is_archived`, override counts |
| `feature-protected-api.json` | `flagsmith api api/v1/projects/1/features/2/ --json` | Full payload showing `tags: [1]` |
| `project-tags.json` | `flagsmith api api/v1/projects/1/tags/ --json` | Tag definitions with `is_permanent: true` |
| `flag-prod.json` | `flagsmith flag get checkout_v3 -e <prod> --json` | Prod serving `B` at weight `100` |
| `flag-dev.json` | `flagsmith flag get checkout_v3 -e <dev> --json` | Dev split `50/50` (`ENV_DISAGREEMENT`) |
| `dependents.json` | `flagsmith api api/v1/environments/.../features/2/dependents/ --json` | Feature dependents (`{ results: [] }`) |
| `feature-health.json` | `flagsmith api api/v1/projects/1/feature-health/events/ --json` | Feature Health events (`[]`) |
