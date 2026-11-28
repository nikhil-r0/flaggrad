# FlagGrad

> **Every experiment deserves an ending.**
> Graduate a winning Flagsmith experiment into permanent code: verify the evidence, remove the losing branch, test the migration, and retire the flag only after the change is deployed.

FlagGrad does **not** decide which experiment should win. Flagsmith supplies the experiment evidence, the developer selects the winning variation, and FlagGrad verifies whether that decision can be safely translated into code.

See:
- [spec.md](./spec.md) — frozen `v1.1` engineering specification and requirement contract
- [AGENTS.md](./AGENTS.md) — agent working contract, architecture boundaries, and verification checklist
- [docs/live-flagsmith-run.md](./docs/live-flagsmith-run.md) — live Flagsmith `v2.295.2` + CLI `v2.0.0` integration findings
- [docs/architecture-decisions.md](./docs/architecture-decisions.md) — `v1` → `v1.1` spec corrections
- [docs/research-pain-points.md](./docs/research-pain-points.md) — developer pain points research and positioning
- [docs/hackathon-playbook.md](./docs/hackathon-playbook.md) — final-stretch execution plan, demo guardrails (`SRM_UNKNOWN` / `FLAGSMITH_DRIFT`), and quick lookup guide
- [docs/test-harness-and-matrix.md](./docs/test-harness-and-matrix.md) — 4-layer test harness, edge-case matrix, and red-green tracker (`npm run status`)
- `tests/fixtures/captured/` — real JSON payloads captured from self-hosted Flagsmith `v2.295.2` via `flagsmith` CLI `v2.0.0`
