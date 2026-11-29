# Track 4 Agent Skill — Live Execution Log & Token Metrics

This document records the end-to-end execution of [`skills/flaggrad-graduate/SKILL.md`](../skills/flaggrad-graduate/SKILL.md) against live self-hosted Flagsmith (`v2.295.2`, `http://localhost:8000`) and Flagsmith CLI (`v2.0.0`).

- **Subagent conversation:** `a4de22f9-bdad-46bc-9548-5ec0e6a3cfc7` (`SkillExecutor`, model `gemini-4-hydrogen-high`)
- **Target experiment:** Experiment `4`, flag `checkout_skill_1795861932264`, winner `express` (isolated from demo experiment `3` / `checkout_v3`)
- **Target repository:** `/tmp/flaggrad-skill-demo-app` (`main` branch, Node ESM checkout module + `node --test` suite)

## 1. Workflow Walkthrough (All 6 Steps & 2 Checkpoints)

1. **Inspect experiment (`exit 0`)**
   ```bash
   flaggrad experiment inspect 4 --environment <PROD_ENV_KEY> --json
   ```
   Returned `status: "completed"`, `resultsAvailable: true`, `sample: "sufficient"`, `srm: "unknown"`, `srmPValue: null`, `isFinal: false`, variants `["control", "express"]`.

2. **Dry-run readiness & AST scan (`exit 11` -> `NEEDS_REVIEW`)**
   ```bash
   flaggrad graduate checkout_skill_1795861932264 \
     --experiment 4 \
     --environment <PROD_ENV_KEY> \
     --environments <PROD_ENV_KEY>,<DEV_ENV_KEY> \
     --winner express \
     --dry-run --json
   ```
   Paused cleanly with `ENV_DISAGREEMENT` (staging vs production environment states differed) and `SRM_UNKNOWN` (Flagsmith `2.295.2` emits `srm_p_value: null` after 100% winner rollout).

   > **Live bug surfaced & fixed during Step 2:** Invoking `flaggrad` via symlink (`/home/home/.local/bin/flaggrad -> dist/bin.js`) initially exited silently because `src/bin.ts` compared `import.meta.url` to `pathToFileURL(process.argv[1]).href` without resolving symlinks. Fixed with `fs.realpathSync(process.argv[1])`, rebuilt (`npm run build`), and resumed the skill cleanly.

3. **Acknowledge blockers & write plan — Checkpoint 1 (`exit 0`)**
   ```bash
   flaggrad graduate checkout_skill_1795861932264 \
     --experiment 4 \
     --environment <PROD_ENV_KEY> \
     --environments <PROD_ENV_KEY>,<DEV_ENV_KEY> \
     --winner express \
     --ack ENV_DISAGREEMENT,SRM_UNKNOWN \
     --out graduation-plan.json --json
   ```
   Returned `decision: "READY_AFTER_MANUAL_REVIEW"`, `planHash: 0fe164d4d8849f3b85cb750e774330e6fcdce9383a9dd663967ff68a26eaf3a7`, approval token `0fe164d4d884`, target `src/checkout.ts`, `affectedTests: []`. The skill agent stopped at **Checkpoint 1** to obtain explicit user approval before modifying code.

4. **Apply plan, run tests, commit — Checkpoint 2 (`exit 0`)**
   After receiving approval (`0fe164d4d884`):
   - `flaggrad plan apply graduation-plan.json --approve 0fe164d4d884 --json` modified `src/checkout.ts` atomically (`exit 0`).
   - `npm test` (`node --test tests/*.mjs`) passed (`1` passed, `0` failed, `0` skipped).
   - Committed on `main` at `9fc483cc755131ff5842e711b28eb3033ce258da`.
   The skill agent stopped at **Checkpoint 2** waiting for deployment confirmation before touching Flagsmith flag state.

5. **Dry-run post-deploy verification (`exit 13`)**
   After deployment confirmation on `main`:
   ```bash
   flaggrad archive checkout_skill_1795861932264 --ref main --dry-run --json
   ```
   Scanned `4` files at `main@9fc483cc755131ff5842e711b28eb3033ce258da` with `0` warnings and refused archival (`DEPLOY_NOT_CONFIRMED`) because `--confirm-deployed` was omitted.

6. **Confirmed archive (`exit 0`)**
   ```bash
   flaggrad archive checkout_skill_1795861932264 --ref main --confirm-deployed --json
   ```
   Returned `archived: true` with `scopeNote: "Verified main@9fc483cc755131ff5842e711b28eb3033ce258da (4 files scanned); other repositories and runtime clients were not verified."`. No `flagsmith feature update` command was executed directly.

## 2. Measured Token & Payload Metrics

### Skill & CLI Payload Footprint (`SKL-4` and `TOK-1`)

| Artifact / Command | Exit Code | Compact JSON Chars | Pretty JSON Chars | Est. Tokens (`ceil(chars/4)`) | Budget (`spec.md`) |
| --- | ---: | ---: | ---: | ---: | --- |
| `skills/flaggrad-graduate/SKILL.md` (at v1.1 run) | — | `2,312` chars (`52` lines) | — | `578` | `<= 300` lines, `<= 2,500` tokens (`SKL-4`) |
| `skills/flaggrad-graduate/SKILL.md` (current v2.0) | — | `3,078` chars (`62` lines) | — | `770` | `<= 300` lines, `<= 2,500` tokens (`SKL-4`) |
| `flaggrad experiment inspect 4 --json` | `0` | `411` | `493` | `103` | `<= 1,500` chars (`TOK-1`) |
| `flaggrad graduate ... --dry-run --json` | `11` | `722` | `890` | `181` | `<= 3,000` chars (`TOK-1`) |
| `flaggrad graduate ... --out graduation-plan.json --json` | `0` | `763` | `935` | `191` | `<= 3,000` chars (`TOK-1`) |
| `flaggrad plan apply ... --json` | `0` | `250` | `296` | `63` | — |
| `flaggrad archive ... --dry-run --json` | `13` | `563` | `615` | `141` | — |
| `flaggrad archive ... --confirm-deployed --json` | `0` | `332` | `370` | `83` | — |
| **Total CLI JSON outputs (all 6 steps)** | — | **`3,041`** | **`3,599`** | **`762`** | — |

### Full Live Agent Session (`SkillExecutor`)

Measured directly from the `PLANNER_RESPONSE` entries in `transcript_full.jsonl` (`32` planner turns, including both interactive approval checkpoints and inspecting the pre-fix `src/bin.ts` symlink issue):

- **Model:** `gemini-4-hydrogen-high`
- **Uncached input tokens (sum across turns):** `89,311`
- **Cache-read input tokens (sum across turns):** `501,435` (prompt caching across 32 turns; kept distinct from uncached input)
- **Output tokens (sum across turns):** `10,205`
- **Final turn context window:** `29,498` tokens (`3,463` uncached input + `26,035` cache-read input)

---

## 3. Controlled Benchmark vs. Baseline Agent (Measured Directly)

A controlled experiment compared the FlagGrad-guided agent (`5b454b0f-9a8e-4fe4-a436-532a64a8d91b`) against a baseline agent (`edaff5fa-199b-4550-8e71-c1973c7382e7`) on experiment `7` (`checkout_bench_exp`) using `gemini-4-hydrogen-high`:

| Dimension | Baseline (Agent + `flagsmith` CLI) | FlagGrad (Agent + `SKILL.md`) | Delta |
| --- | ---: | ---: | --- |
| **Final Context Window** | `43,095` tokens | `25,920` tokens | **`-39.9%` reduction** |
| **Output Tokens** | `12,400` | `8,180` | **`-34.0%` reduction** |
| **Cache-Read Input** | `619,564` | `398,766` | **`-35.6%` reduction** |
| **Production Files Read by LLM** | `5` files | **`0` files** | **`-100%`** |
| **Production Files Edited by LLM** | `1` file (`1,240` edit tokens) | **`0` files** | **`-100%`** |
| **AST Codemod** | LLM-drafted replacement | Deterministic compiler AST | **100% byte-for-byte fidelity** |

Reproduce this benchmark locally:
```bash
npm run bench
```

