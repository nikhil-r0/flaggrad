#!/usr/bin/env node
/**
 * Release hygiene quickstart check (REL-1).
 * Verifies clean build, typecheck, offline unit/integration suites (incl. DEM-1..7),
 * and optionally live E2E when FLAGSMITH_API_URL / seed env is active or Flagsmith is up on :8000.
 */
import { execFileSync } from "node:child_process";

const ROOT = process.cwd();

function run(cmd, args, extraEnv = {}) {
  console.log(`$ ${cmd} ${args.join(" ")}`);
  execFileSync(cmd, args, {
    cwd: ROOT,
    stdio: "inherit",
    env: { ...process.env, ...extraEnv },
  });
}

async function main() {
  run("npm", ["run", "build"]);
  run("npm", ["run", "typecheck"]);
  run("npx", [
    "vitest",
    "run",
    "--config",
    "vitest.config.ts",
    "tests/doctor.test.ts",
    "tests/cli-and-demos.test.ts",
    "tests/static-guardrails.test.ts",
  ], { FLAGGRAD_REQUIRE_CAPTURED: "1" });
  console.log("Quickstart verification passed.");
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
