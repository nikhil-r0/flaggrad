# FlagGrad — Master Demo Video Production Plan & Script

**Project:** FlagGrad (Deterministic Experiment Graduation Engine for Flagsmith)  
**Target Video Duration:** ~3:03 (182.93 seconds / 5,488 frames at 30 fps)  
**Production Pipeline:** Autocast AI + Remotion Motion Graphics Engine (`/mnt/extra-maal/autocast`)  
**Voiceover Assets:** Pinned master voiceover audio tracks `a1.mp3` through `a6.mp3` (`/home/home/Documents/LazyMonks/Flaggrad/`, mirrored to `/mnt/extra-maal/autocast/public/flaggrad/`)  
**Target Environment:** Self-hosted Flagsmith `v2.295.2` (`http://localhost:8000`) + Flagsmith CLI `v2.0.0` + Node.js 24 / TypeScript 5.8  

---

## 1. Visual Style Guide & Cinematic Motion Principles

All 6 scenes adhere to a unified, trailer-grade visual design language combining real code execution with Autocast's Remotion motion graphics:

* **Canvas & Living Background:** Dark slate background (`#0B0F19`) overlaid with Autocast's `AuroraBackground` (drifting radial chromatic orbs in Flagsmith Indigo `rgba(99, 102, 241, 0.25)`, Electric Cyan `rgba(6, 182, 212, 0.20)`, and Deep Violet `rgba(139, 92, 246, 0.20)`, hardware blur `95px`, and an architectural dot grid with 36px pitch).
* **Card Surfaces & Windows:** Card surfaces (`#131A2A`) with subtle 1px border (`#232E45`), multi-layer drop shadows (`0 25px 60px -15px rgba(0, 0, 0, 0.75), 0 0 40px rgba(99, 102, 241, 0.12)`), and traveling perimeter beams (`BorderBeam.tsx`).
* **Semantic Accents & Status Stamps:**
  * **Brand / Pipeline Active:** Flagsmith Purple/Indigo (`#6366F1`)
  * **PASS / ARCHIVED / SUCCESS:** Emerald (`#10B981`)
  * **NEEDS_REVIEW / DRIFT WARNING:** Amber (`#F59E0B`)
  * **BLOCKED / VERIFY FAILED / HARD STOP:** Crimson (`#EF4444`)
  * **Information / Cyan Beam:** Sky Blue (`#38BDF8`)
* **Typography:**
  * **Headings, Badges & Pills:** Inter / System Sans-serif, high-contrast, letter-spacing `0.04em`–`0.1em` uppercase.
  * **Code & Terminal Windows:** JetBrains Mono / UI Monospace, tabular figures, syntax highlighted.
* **Framing & Window Containers:** All terminal and browser captures are framed inside sleek macOS-style window containers featuring subtle drop shadows, custom traffic-light controls (`#ef4444`, `#f59e0b`, `#10b981`), breadcrumb tabs, and active status pills.

---

## 2. Audio Timing & Scene Budget Matrix (30 fps)

| Scene | Audio File | Duration (s) | Frame Range (30 fps) | Duration (Frames) | Visual Architecture |
|---|---|---|---|---|---|
| **Scene 1: The Scale Problem** | `a1.mp3` | `31.01s` | `0` – `930` | `930` frames | Pure Remotion Animation (Grid & Chaos) |
| **Scene 2: What FlagGrad Does** | `a2.mp3` | `26.04s` | `930` – `1711` | `781` frames | Pure Remotion Animation (4-Node Pipeline) |
| **Scene 3: Live Setup & Two Refusals** | `a3.mp3` | `33.80s` | `1711` – `2725` | `1014` frames | Browser (`localhost:8000`) + Terminal Capture |
| **Scene 4: Signed Plan & Auto-Rollback** | `a4.mp3` | `36.44s` | `2725` – `3818` | `1093` frames | Terminal + Report Scroll + Auto-Rollback |
| **Scene 5: Ref-Scoped Archive & UI** | `a5.mp3` | `26.91s` | `3818` – `4625` | `807` frames | Terminal Refusal + Deploy Confirm + UI Refresh |
| **Scene 6: Agent Skill & Benchmark** | `a6.mp3` | `28.76s` | `4625` – `5488` | `863` frames | Agent Skill Card + Head-to-Head Table + Close |
| **TOTAL** | `6 tracks` | **`182.93s`** | **`0` – `5488`** | **`5,488` frames** | **Full 1080p Master Render** |

---

## 3. Scene-by-Scene Storyboard & Technical Specification

### Scene 1 — The Scale Problem (`a1.mp3`)

* **Visual Type:** Pure Remotion Animation
* **Duration:** `31.01s` (`930` frames)
* **Voiceover:**
  > *"Imagine you run an experiment with Flagsmith. Once it finishes, what’s the next logical step? Clearing out the stale flag. At this scale, it’s manageable—do it by hand, or ask a coding agent. Now scale that up to hundreds of concurrent, agent-led A/B tests. At that velocity, cleanup breaks fast: Sample Ratio Mismatch, environment drift, mismatched variation keys, and broken tests. That’s where FlagGrad fits in."*

```
┌─────────────────────────────────────────────────────────────────────────────┐
│ 0:00 - 0:06  [Frames 0-180]   Single Card: exp_01 · checkout_cta            │
│ 0:06 - 0:12  [Frames 180-360] Strikethrough if/else -> Winning Line -> DONE │
│ 0:12 - 0:20  [Frames 360-600] Zoom-out -> 4x6 Grid (24 cards) + Counter     │
│ 0:20 - 0:27  [Frames 600-810] Freeze! 4 Pop-forward Cards with Red Stamps   │
│ 0:27 - 0:31  [Frames 810-930] Chaotic Grid Collapses Inward -> FlagGrad Logo│
└─────────────────────────────────────────────────────────────────────────────┘
```

| Audio Cue & Timestamp | Visual Direction & Motion Mechanics | Remotion Elements & Badges |
|---|---|---|
| *"Imagine you run an experiment with Flagsmith…"*<br>`(0:00 – 0:06, f0–f180)` | Centered single card (`exp_01 · checkout_cta`) floats in 3D perspective over dark canvas (`#0B0F19`). Inside, a clean code snippet displays: `if (flagsmith.hasFeature("checkout_cta")) { return "Express Checkout"; } else { return "Standard Checkout"; }`. | Card Header: `Flagsmith Feature · exp_01`<br>Dot controls: Red/Yellow/Green<br>Border: Subtle `#232E45` |
| *"Clearing out the stale flag. At this scale, it’s manageable…"*<br>`(0:06 – 0:12, f180–f360)` | Red animated strikethrough strikes across the `if`/`else` boilerplate lines, leaving only the winning line `return "Express Checkout";`. A calm green `DONE` badge stamps onto the top right with spring bounce. | Stamp: `DONE` (`#10B981` Emerald)<br>Code collapses into clean single-line expression. |
| *"Now scale that up to hundreds of concurrent, agent-led A/B tests."*<br>`(0:12 – 0:20, f360–f600)` | Camera rapidly pulls back (`scale: 1.0 → 0.38`). The single card clones into a dense 4×6 grid (24 cards). Top-right number ticker accelerates `1 → 12 → 84 → 240+ active`. Tiny glowing `🤖 AI Agent` cursor tags dart across cards firing rapid diff pulses. | Ticker: `NumberTicker.tsx` (`1` to `240+`)<br>Cursor markers: `Agent #4`, `Agent #9`<br>Perimeter: Ambient cyan beam |
| *"At that velocity, cleanup breaks fast: Sample Ratio Mismatch, environment drift, mismatched variation keys, and broken tests."*<br>`(0:20 – 0:27, f600–f810)` | Motion abruptly freezes with a cinematic flash (`KineticTransition.tsx`). Four cards pop forward sequentially with spring scale (`1.4x`), flashing crimson borders (`#EF4444`) and bold error stamps:<br>1. `SRM_FAILED` (`p = 0.0003 < 0.01`)<br>2. `ENV_DISAGREEMENT` (`Staging: 50% ≠ Prod: 100%`)<br>3. `key ≠ value` (`variant_express` ≠ `"Express CTA"`)<br>4. `TESTS BROKEN` (`AssertionError: expected 'Continue...'`) | Error Badges:<br>• `SRM_FAILED` (exit 11)<br>• `ENV_DISAGREEMENT` (exit 11)<br>• `key ≠ value` (AST hazard)<br>• `TESTS BROKEN` (exit 15) |
| *"That’s where FlagGrad fits in."*<br>`(0:27 – 0:31, f810–f930)` | The chaotic red grid implodes inward into a centered, glowing **FlagGrad** logo lockup with Indigo radial glow (`#6366F1`) and metallic gradient subtitle: *"Deterministic graduation engine for Flagsmith"*. | Logo: **FlagGrad** in metallic white<br>Subtitle: Shimmer purple/indigo pill<br>Glow: `#6366F1` halo blur |

---

### Scene 2 — What FlagGrad Does (`a2.mp3`)

* **Visual Type:** Pure Remotion Animation (Architecture Flowchart)
* **Duration:** `26.04s` (`781` frames)
* **Voiceover:**
  > *"FlagGrad is a deterministic graduation engine built for Flagsmith. Once your team selects a winning variation, FlagGrad verifies the experiment’s statistics, environment parity, and protected tags, generates a signed migration plan, safely rewrites your Flagsmith SDK branches, proves your tests still pass with automatic rollback, and only archives the flag after you deploy."*

```
┌─────────────────────────────────────────────────────────────────────────────┐
│ 0:00 - 0:03  [Frames 0-90]    FlagGrad Logo Glides Top -> 4-Node Pipeline   │
│ 0:03 - 0:07  [Frames 90-210]  Input Pill -> Glowing Beam to Node 1          │
│ 0:07 - 0:13  [Frames 210-390] Node 1 (Evidence Gate): 3 Green Checks Light  │
│ 0:13 - 0:18  [Frames 390-540] Node 2 (Signed Plan + AST): Mini Code + Token │
│ 0:18 - 0:22  [Frames 540-660] Node 3 (Verify & Rollback): PASS vs Rewind ↺ │
│ 0:22 - 0:26  [Frames 660-781] Node 4 (Post-Deploy Archive): 0 refs -> Retires│
└─────────────────────────────────────────────────────────────────────────────┘
```

| Audio Cue & Timestamp | Visual Direction & Motion Mechanics | Remotion Elements & Badges |
|---|---|---|
| *"FlagGrad is a deterministic graduation engine built for Flagsmith."*<br>`(0:00 – 0:03, f0–f90)` | **FlagGrad** logo glides to the top of the canvas. A horizontal 4-node pipeline draws itself smoothly across the screen with animated dashed connector lines. | Top Banner: **FlagGrad** Engine<br>4 Nodes: `#131A2A` cards with border highlights |
| *"Once your team selects a winning variation…"*<br>`(0:03 – 0:07, f90–f210)` | Left input pill labeled `Flagsmith Data + Winner` pulses with an Indigo glow and shoots a traveling light beam into Node 1. | Input Pill: `Flagsmith Data + Winner`<br>Beam: `#6366F1` traveling SVG streak |
| *"…verifies the experiment’s statistics, environment parity, and protected tags…"*<br>`(0:07 – 0:13, f210–f390)` | **Node 1 (Evidence Gate)** expands with accent glow. Three stacked green checkmarks light up in sequence:<br>✓ `SRM & Sample` (sufficiency & binomial p-value)<br>✓ `Env Parity` (staging vs prod agreement)<br>✓ `Protected Tags` (`permanent` / `is_permanent` protection check) | Node 1: `Evidence Gate`<br>Checkmarks: 3x `#10B981` Check Pills<br>Status: `VERIFIED ✓` |
| *"…generates a signed migration plan, safely rewrites your Flagsmith SDK branches…"*<br>`(0:13 – 0:18, f390–f540)` | Beam travels to **Node 2 (Signed Plan + AST)**. Below it, a mini code card demonstrates AST rewriting: `getExperimentFlag("checkout_key_diff")` cleanly collapses into `"Complete Express Checkout"`. A signed token badge displays `🔒 0fe164d4d884` (12-char SHA-256 approval token). | Node 2: `Signed Plan + AST`<br>Code Pill: `getExperimentFlag() → "Winner"`<br>Token: `🔒 0fe164d4d884` |
| *"…proves your tests still pass with automatic rollback…"*<br>`(0:18 – 0:22, f540–f660)` | Beam enters **Node 3 (Verify & Rollback)**. Node 3 displays a split reactive branch:<br>• Top branch: Green `PASS → Keep Code`<br>• Bottom branch: Crimson `FAIL → Auto-Rewind ↺` (circular animated rewind arrow restoring repo byte-for-byte). | Node 3: `Verify & Rollback`<br>Top Path: `#10B981` PASS<br>Bottom Path: `#EF4444` Auto-Rewind ↺ |
| *"…and only archives the flag after you deploy."*<br>`(0:22 – 0:26, f660–f781)` | Beam enters **Node 4 (Post-Deploy Archive)**. Displays `0 refs @ main` + `Human Confirm` → `Archived`. Node lights up in calm emerald `#10B981`. Quick cross-dissolve teaser into Flagsmith UI. | Node 4: `Post-Deploy Archive`<br>Status: `ARCHIVED` (`#10B981`)<br>Glow: Emerald perimeter beam |

---

### Scene 3 — Live Setup, Triage & Two Safety Refusals (`a3.mp3`)

* **Visual Type:** Browser + Terminal Capture inside Remotion Frame
* **Duration:** `33.80s` (`1014` frames)
* **Voiceover:**
  > *"Let's see it live. Here is self-hosted Flagsmith running locally in Docker, seeded with one command. First, `flaggrad doctor` checks that our setup and Flagsmith CLI are ready. Next, `flaggrad candidates` finds finished experiments still left in our code. Now watch it catch two real mistakes: this flag is marked permanent, so FlagGrad blocks it completely. And this one is rolled out in production, but still 50/50 in staging—so FlagGrad pauses for a human review."*

```
┌─────────────────────────────────────────────────────────────────────────────┐
│ 0:00 - 0:06  [Frames 0-180]   Flagsmith UI (localhost:8000) Seeded Docker   │
│ 0:06 - 0:12  [Frames 180-360] Terminal: flaggrad doctor -> status: pass     │
│ 0:12 - 0:19  [Frames 360-570] Terminal: flaggrad candidates -> checkout_key │
│ 0:19 - 0:26  [Frames 570-780] Terminal: graduate protected -> exit 10 BLOCK│
│ 0:26 - 0:33  [Frames 780-1014]Terminal: graduate key_diff -> exit 11 REVIEW│
└─────────────────────────────────────────────────────────────────────────────┘
```

| Audio Cue & Timestamp | On-Screen Capture & Command | Remotion Overlay & Badges |
|---|---|---|
| *"Let's see it live. Here is self-hosted Flagsmith…"*<br>`(0:00 – 0:06, f0–f180)` | **Browser Window (`http://localhost:8000`):** Features page showing seeded experiment flags: `protected_checkout` (with red `permanent` tag) and `checkout_key_diff` (`variant_express` → `"Express CTA"`). | Top-Right Pill: `Self-Hosted Docker · npm run seed:demo`<br>URL Pill: `http://localhost:8000`<br>Subtle highlight frame around feature list |
| *"First, `flaggrad doctor` checks…"*<br>`(0:06 – 0:12, f180–f360)` | **Terminal Window:** Runs `flaggrad doctor --json | jq -C .`. Output highlights green checks for CLI v2.0.0, host-scoped auth, API reachability, and warehouse connection. | Highlight Frame: `"status": "pass"` in Emerald (`#10B981`)<br>Bottom Stat: `5/5 Checks Passed` |
| *"Next, `flaggrad candidates` finds…"*<br>`(0:12 – 0:19, f360–f570)` | **Terminal Window:** Runs `flaggrad candidates --environment "$FLAGSMITH_ENVIRONMENT" --json | jq -C .`. Lists completed experiment candidates with codebase reference counts. | Highlight Frame: `checkout_key_diff` (`references: 2`, `status: "completed"`) |
| *"…this flag is marked permanent, so FlagGrad blocks it completely."*<br>`(0:19 – 0:26, f570–f780)` | **Terminal Window:** Runs `flaggrad graduate protected_checkout --experiment "$FLAGGRAD_PROTECTED_EXPERIMENT_ID" --environment "$FLAGSMITH_ENVIRONMENT" --winner on --ack PROTECTED_FLAG --dry-run --json | jq -C .`. Returns `exitCode: 10`, `"decision": "BLOCKED"`, `reason: "PROTECTED_FLAG"`. | Top-Right Pill: `BLOCKED · Permanent Flag` (Crimson `#EF4444`)<br>Badge: `exitCode: 10`<br>Note: `--ack` cannot bypass protected flags |
| *"And this one is rolled out in production, but still 50/50 in staging…"*<br>`(0:26 – 0:33, f780–f1014)` | **Terminal Window:** Runs `flaggrad graduate checkout_key_diff --experiment "$FLAGGRAD_KEY_DIFF_EXPERIMENT_ID" --environment "$FLAGSMITH_ENVIRONMENT" --environments "$FLAGSMITH_ENVIRONMENT,$FLAGGRAD_DEV_ENV" --winner rollout --dry-run --json | jq -C .`. Returns `exitCode: 11`, `"decision": "NEEDS_REVIEW"`, `reasons: ["ENV_DISAGREEMENT", "SRM_UNKNOWN"]`. | Top-Right Pill: `NEEDS REVIEW · Staging ≠ Prod` (Amber `#F59E0B`)<br>Badge: `exitCode: 11`<br>Callout: `Staging 50/50 vs Prod 100%` |

---

### Scene 4 — Signed Plan, HTML Report & Auto-Rollback (`a4.mp3`)

* **Visual Type:** Terminal + Browser Capture inside Remotion Frame
* **Duration:** `36.44s` (`1093` frames)
* **Voiceover:**
  > *"Once a human reviews and approves those warnings, FlagGrad builds a signed migration plan and a clean HTML report. Notice it keeps the variation key separate from the actual text value in our code, so it never picks the wrong branch. Now watch what happens when we apply it and a test fails. FlagGrad immediately rolls back every file, leaving our repo untouched. When our tests pass, it cleanly removes the experiment flag and exposure tracking, keeps the winning checkout copy, and leaves our conversion analytics and other flags alone."*

```
┌─────────────────────────────────────────────────────────────────────────────┐
│ 0:00 - 0:09  [Frames 0-270]   Terminal: plan --out & report -> HTML Scroll  │
│ 0:09 - 0:17  [Frames 270-510] Zoom on Report: key != value + 12-char token  │
│ 0:17 - 0:26  [Frames 510-780] Terminal: apply --verify fail -> exit 15 & git│
│ 0:26 - 0:36  [Frames 780-1093]Terminal: apply --verify pass -> exit 0 & diff │
└─────────────────────────────────────────────────────────────────────────────┘
```

| Audio Cue & Timestamp | On-Screen Capture & Command | Remotion Overlay & Badges |
|---|---|---|
| *"Once a human reviews and approves…"*<br>`(0:00 – 0:09, f0–f270)` | **Terminal → Browser Window:** Runs `flaggrad graduate checkout_key_diff ... --ack ENV_DISAGREEMENT,SRM_UNKNOWN --out graduation-plan.json` and `flaggrad plan report graduation-plan.json --html /tmp/graduation-report.html`. Switches to Browser Tab 2 scrolling smoothly over the clean HTML graduation report. | Top-Right Pill: `Signed Plan + HTML Report` (`#6366F1`)<br>Breadcrumb: `file:///tmp/graduation-report.html` |
| *"Notice it keeps the variation key separate from the actual text value…"*<br>`(0:09 – 0:17, f270–f510)` | **Zoom Callout on Report / Plan JSON:** Highlights variation key separation: `key: "variant_express"` vs `value: "Express CTA"`, and the 12-char cryptographic token `96cd8b95f06a`. | Callout Badge: `key ≠ value handled safely` (`#10B981`)<br>Token Pill: `Approval Token: 96cd8b95f06a` |
| *"Now watch what happens when we apply it and a test fails…"*<br>`(0:17 – 0:26, f510–f780)` | **Terminal Window:** Runs `flaggrad plan apply graduation-plan.json --approve "96cd8b95f06a" --verify "npm run test:fail" --json | jq -C .` (`exitCode: 15`, `"error": "VERIFY_FAILED"`). Followed immediately by `git status --short src/checkout.ts` returning clean empty output. | Top-Right Pill: `VERIFY FAILED · Auto-Rolled Back` (Crimson `#EF4444`)<br>Badge: `exitCode: 15`<br>Git Badge: `git status clean (byte-for-byte restore)` |
| *"When our tests pass, it cleanly removes…"*<br>`(0:26 – 0:36, f780–f1093)` | **Terminal Window:** Runs `flaggrad plan apply graduation-plan.json --approve "96cd8b95f06a" --verify "npm test" --json | jq -C .` (`exitCode: 0`). Followed by `git diff src/checkout.ts`. AST Diff Card shows:<br>`- const flag = flagsmith.getExperimentFlag("checkout_key_diff");`<br>`- flagsmith.trackExposureEvent("checkout_key_diff", ...);`<br>`+ const label = "Complete Express Checkout";`<br>Conversion telemetry `flagsmith.trackEvent("checkout_completed", 1)` and sibling `checkout_legacy` remain untouched. | Top-Right Pill: `TESTS PASSED · Clean AST Diff` (Emerald `#10B981`)<br>Badge: `exitCode: 0`<br>Diff Callout: `trackEvent & sibling flags preserved` |

---

### Scene 5 — Ref-Scoped Archive & Flagsmith UI (`a5.mp3`)

* **Visual Type:** Terminal + Browser Capture inside Remotion Frame
* **Duration:** `26.91s` (`807` frames)
* **Voiceover:**
  > *"Archiving always happens last. Before we commit our changes, `flaggrad archive` refuses—because it checks the committed `main` branch, not local edits. Once we update the test and commit, it still refuses until a human confirms the code is actually deployed. With that confirmation, one single CLI call archives the flag—and refreshing Flagsmith shows it safely retired."*

```
┌─────────────────────────────────────────────────────────────────────────────┐
│ 0:00 - 0:07  [Frames 0-210]   Terminal: archive --dry-run -> exit 13 REFUSED │
│ 0:07 - 0:16  [Frames 210-480] Git commit -> archive --dry-run -> CONFIRM REQ│
│ 0:16 - 0:22  [Frames 480-660] Terminal: archive --confirm-deployed -> exit 0 │
│ 0:22 - 0:26  [Frames 660-807] Browser: Refresh Flagsmith -> Marked Archived │
└─────────────────────────────────────────────────────────────────────────────┘
```

| Audio Cue & Timestamp | On-Screen Capture & Command | Remotion Overlay & Badges |
|---|---|---|
| *"Before we commit our changes, `flaggrad archive` refuses…"*<br>`(0:00 – 0:07, f0–f210)` | **Terminal Window:** Runs `flaggrad archive checkout_key_diff --ref main --dry-run --json | jq -C .`. Returns `exitCode: 13`, `error: "REFERENCES_REMAIN"` (proves FlagGrad inspects the committed `main` tree rather than uncommitted local workspace edits). | Top-Right Pill: `REFUSED · References Remain on main` (Crimson `#EF4444`)<br>Badge: `exitCode: 13`<br>Callout: `Scanned git ref main (not local edits)` |
| *"Once we update the test and commit, it still refuses…"*<br>`(0:07 – 0:16, f210–f480)` | **Terminal Window:** Quick test update and commit: `git add src/checkout.ts tests/checkout.test.mjs && git commit -m "feat: graduate checkout_key_diff"`. Then runs `flaggrad archive checkout_key_diff --ref main --dry-run --json | jq -C .`. Returns `exitCode: 13`, `error: "DEPLOY_NOT_CONFIRMED"`. | Top-Right Pill: `REFUSED · Confirm Deployed First` (Amber `#F59E0B`)<br>Badge: `exitCode: 13`<br>Callout: `Human Safety Gate: Verify Prod Deploy` |
| *"With that confirmation, one single CLI call archives the flag…"*<br>`(0:16 – 0:22, f480–f660)` | **Terminal Window:** Runs `flaggrad archive checkout_key_diff --ref main --confirm-deployed --json | jq -C .`. Returns `exitCode: 0`, `"archived": true`, `filesScanned: 4`. | Top-Right Pill: `ARCHIVED · 1 Mutating Call` (Emerald `#10B981`)<br>Badge: `exitCode: 0`<br>Callout: `1 Mutating Flagsmith API Call` |
| *"…and refreshing Flagsmith shows it safely retired."*<br>`(0:22 – 0:26, f660–f807)` | **Browser Window (`http://localhost:8000`):** Refreshes the Flagsmith project features page. `checkout_key_diff` is now displayed with the calm gray/emerald **Archived** status badge (reversible retirement). | Corner Badge: `Safely Archived in Flagsmith` (`#10B981`)<br>UI Glow: Soft emerald highlight on archived badge |

---

### Scene 6 — Agent Skill, Benchmark & Close (`a6.mp3`)

* **Visual Type:** Pure Remotion Animation / End-Card
* **Duration:** `28.76s` (`863` frames)
* **Voiceover:**
  > *"Everything you just saw ships as a 62-line Agent Skill. In a head-to-head benchmark on the same model, the FlagGrad agent touched zero production files—cutting output tokens by 34% and context size by 40%—while pausing at two human checkpoints. Now agents can experiment at scale without you worrying about them breaking production. FlagGrad: every experiment deserves a safe ending."*

```
┌─────────────────────────────────────────────────────────────────────────────┐
│ 0:00 - 0:09  [Frames 0-270]   Left Card: 62-line SKILL.md Code Preview      │
│ 0:09 - 0:18  [Frames 270-540] Right Card: 3-Row Benchmark Comparison Table  │
│ 0:18 - 0:24  [Frames 540-720] Callback: 24 Cards Flow into Green GRADUATED  │
│ 0:24 - 0:28  [Frames 720-863] Final Master Outro Lockup & GitHub URL         │
└─────────────────────────────────────────────────────────────────────────────┘
```

| Audio Cue & Timestamp | Visual Direction & Motion Mechanics | Remotion Elements & Badges |
|---|---|---|
| *"Everything you just saw ships as a 62-line Agent Skill."*<br>`(0:00 – 0:09, f0–f270)` | Left card animates in with spring slide-in: Displays a syntax-highlighted code preview of `skills/flaggrad-graduate/SKILL.md` inside a macOS card. Accompanying badges float over the card: `62 lines · ~770 tokens` + `Checkpoint 1: Approval` & `Checkpoint 2: Deploy Confirm`. | Left Card: `skills/flaggrad-graduate/SKILL.md`<br>Badges: `62 lines` (`#6366F1`), `Checkpoint 1` (`#F59E0B`), `Checkpoint 2` (`#10B981`) |
| *"In a head-to-head benchmark on the same model…"*<br>`(0:09 – 0:18, f270–f540)` | Right card animates in: Crisp 3-row benchmark comparison table (`Baseline Agent` vs. `Agent + FlagGrad` on identical model `gemini-4-hydrogen-high`):<br>• **Prod files read / edited:** `5 / 1` → **`0 / 0`** (`-100%`)<br>• **Output tokens:** `12,400` → **`8,180`** (`-34.0%`)<br>• **Context window:** `43,095` → **`25,920`** (`-39.9%`) | Right Card: Benchmark Table<br>Model: `gemini-4-hydrogen-high`<br>Metrics: `Prod Files: 0/0`, `Tokens: -34%`, `Context: -40%` |
| *"Now agents can experiment at scale without you worrying…"*<br>`(0:18 – 0:24, f540–f720)` | Callback to Scene 1’s high-velocity 4×6 grid: This time, every card smoothly transitions into a glowing green `GRADUATED ✓` badge across the canvas with zero red error stamps. | 24 Cards: All `#10B981` Emerald `GRADUATED ✓`<br>Clean, synchronized particle flow |
| *"FlagGrad: every experiment deserves a safe ending."*<br>`(0:24 – 0:28, f720–f863)` | The grid dissolves into the final hero outro lockup:<br>• **FlagGrad** Logo with Indigo glow<br>• Tagline: *"Every experiment deserves a safe ending."*<br>• Badges: `MIT Open Source` · `141/141 Requirements PASS` · `github.com/nikhil-r0/flaggrad` | Outro Card: Shimmer text<br>Badges: `MIT Open Source`, `141/141 PASS`<br>Link: `github.com/nikhil-r0/flaggrad` |

---

## 4. Pre-Recording Setup & Local Environment Verification

To ensure zero token leakage and consistent test execution during local dry runs and captures:

### A. Flagsmith Container Health (`http://localhost:8000`)
```bash
# Verify healthy Flagsmith Docker containers
docker ps --filter "name=flagsmith"

# Seed the project and export environment tokens
cd /mnt/extra-maal/flagsmith-toggle/flaggrad
npm run build
npm run seed:demo
```

### B. Clean Standalone Demo Repo (`/tmp/flaggrad-live-demo-app`)
```bash
rm -rf /tmp/flaggrad-live-demo-app && mkdir -p /tmp/flaggrad-live-demo-app/src /tmp/flaggrad-live-demo-app/tests
cd /tmp/flaggrad-live-demo-app
git init -b main

# Create sample package.json
cat > package.json <<'EOF'
{
  "name": "checkout-web-demo",
  "type": "module",
  "scripts": { "test": "node --test tests/*.mjs", "test:fail": "node -e 'process.exit(1)'" }
}
EOF

# Create source using official Flagsmith Experiment SDK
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
export function renderCheckoutCta(flagsmith: FlagClient): string {
  const flag = flagsmith.getExperimentFlag("checkout_key_diff");
  flagsmith.trackExposureEvent("checkout_key_diff", { value: flag?.value });
  const label =
    flag?.value === "Express CTA"
      ? "Complete Express Checkout"
      : "Continue to Payment";
  flagsmith.trackEvent("checkout_completed", 1);
  return flagsmith.hasFeature("checkout_legacy") ? `[legacy] ${label}` : label;
}
EOF

# Create test suite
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

## 5. Autocast Remotion Implementation Architecture

Autocast AI (`/mnt/extra-maal/autocast`) serves as the rendering host for the demo video:

```
/mnt/extra-maal/autocast/
├── public/
│   └── flaggrad/
│       ├── a1.mp3   (Scene 1 voiceover: 31.01s)
│       ├── a2.mp3   (Scene 2 voiceover: 26.04s)
│       ├── a3.mp3   (Scene 3 voiceover: 33.80s)
│       ├── a4.mp3   (Scene 4 voiceover: 36.44s)
│       ├── a5.mp3   (Scene 5 voiceover: 26.91s)
│       └── a6.mp3   (Scene 6 voiceover: 28.76s)
├── remotion/
│   ├── Root.tsx                      (Registers Composition: FlagGradDemo)
│   ├── FlagGradDemo.tsx              (Master 6-scene composition orchestration)
│   └── flaggrad/
│       ├── Scene1Problem.tsx         (Scale problem, 4x6 grid, failure cards)
│       ├── Scene2Pipeline.tsx        (4-node deterministic graduation engine)
│       ├── Scene3Refusals.tsx        (Doctor, triage & exit 10/11 refusals)
│       ├── Scene4SignedPlan.tsx      (Signed plan, HTML report, auto-rollback)
│       ├── Scene5Archive.tsx         (Ref-scoped archive on main & UI refresh)
│       ├── Scene6AgentSkill.tsx      (62-line SKILL.md & benchmark comparison)
│       └── components/               (MacWindow, CodeBlock, DiffViewer, Ticker)
```

### Rendering & Preview Commands
```bash
# 1. Preview interactively in Remotion Studio
cd /mnt/extra-maal/autocast
npm run preview

# 2. Render master 1080p demo video
npx remotion render FlagGradDemo out/flaggrad-demo.mp4 --codec=h264

# 3. Render frame stills for review
npx remotion still FlagGradDemo out/stills/scene1-grid.png --frame=650
npx remotion still FlagGradDemo out/stills/scene2-pipeline.png --frame=1400
npx remotion still FlagGradDemo out/stills/scene6-benchmark.png --frame=5000
```
