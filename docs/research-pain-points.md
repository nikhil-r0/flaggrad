# Flagsmith Developer Pain Points & FlagGrad Positioning

This note summarizes the developer pain points gathered from Flagsmith GitHub issues (`Flagsmith/flagsmith`, `Flagsmith/flagsmith-js-client`, `Flagsmith/flagsmith-nodejs-client`, `Flagsmith/flagsmith-python-client`, `Flagsmith/flagsmith-cli`), Reddit (`r/devops`, `r/selfhosted`, `r/QualityAssurance`), Hacker News, and Flagsmith's own documentation, and explains why **FlagGrad** targets a real gap.

---

## 1. Documented Flagsmith Pain Points

1. **Flag lifecycle & stale flag rot (`r/devops`, `stale-flags.md`, `code-references.md`):**
   - Flagsmith's built-in **Stale Flag Detection** requires **Scale-up or Enterprise** plans plus Feature Versioning—free self-hosted OSS users do not get automated stale detection.
   - Flagsmith's **Code References** integration currently supports **GitHub Actions only**, leaving local/other-VCS workflows uncovered.
2. **Multi-environment drift & comparison bugs (`Flagsmith/flagsmith #7619`, `#1204`):**
   - Teams struggle to verify whether `Development`, `Staging`, and `Production` agree—especially for **multivariate split percentages** (`#7619`) and segment overrides (`#1204`).
3. **Dashboard-vs-GitOps drift & testing friction (`r/devops`, `r/QualityAssurance`):**
   - Toggling flags or ending experiments in the UI bypasses PR review and leaves dead code behind without an auditable decision record linking experiment evidence to the code diff.
4. **Type safety & unstructured configs (`r/devops`, `flagsmith-js-client` issues):**
   - Flag keys are unvalidated strings and JSON payloads lack built-in schema safety; removing flags manually risks breaking surrounding logic or leaving stale references.
5. **Self-hosted OSS vs. Enterprise boundaries (`HN`, `r/selfhosted`, `enterprise-edition.md`):**
   - Workflows (Change Requests, Flag Scheduling), RBAC, SAML, and Stale Flag Detection are closed-source/Enterprise, leaving OSS teams wanting lightweight PR-based safety gates.
6. **React Native / Next.js SDK sharp edges (`flagsmith-js-client`, `flagsmith-nodejs-client #179`, `#195`):**
   - `@flagsmith/react-native` + `@flagsmith/flagsmith/react` already cover basic RN hooks/caching, so building another RN SDK would be redundant; real mobile/web pain is around safe flag retirement, environment verification, and preventing production drift.

---

## 2. Why FlagGrad Is Different

- **Not a generic "AI deletes a flag" script:** FlagGrad does not guess winners or blindly strip `if` blocks.
- **Evidence-first gating:** Reads real Flagsmith experiment statistics (SRM, sample counts, Bayesian inference), environment state, segment/identity overrides, protected tags, and dependents—failing closed whenever evidence is missing or invalid.
- **Safe narrow codemod + post-deploy archival:** Preserves lexical scope in JS/TS transforms, refuses archival until changes are committed at `--ref` with zero remaining code/test references and explicit deployment confirmation.
- **Track 3 + Track 4 fit:** Runs against self-hosted Flagsmith via the official `flagsmith` CLI v2+, and exposes a token-budgeted `--json` interface driven by an Agent Skill (`skills/flaggrad-graduate/SKILL.md`) with mandatory human checkpoints.
