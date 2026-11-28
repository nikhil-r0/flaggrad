# FlagGrad

> **Every experiment deserves an ending.**
> Graduate a winning Flagsmith experiment into permanent code: verify the evidence, remove the losing branch, test the migration, and retire the flag only after the change is deployed.

FlagGrad does **not** decide which experiment should win. Flagsmith supplies the experiment evidence, the developer selects the winning variation, and FlagGrad verifies whether that decision can be safely translated into code.

See [spec.md](./spec.md) for the frozen v1.1 engineering specification and requirement contract, and `tests/fixtures/captured/` for live payloads captured from self-hosted Flagsmith `v2.295.2` via `flagsmith` CLI `v2.0.0`.
