import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runCliCommand } from "../../src/commands.js";
import { FlagsmithCli } from "../../src/flagsmith/cli.js";
import { GitRepo } from "../../src/repo.js";
import { createTempRepo, type TempRepo } from "../helpers/tempRepo.js";

const repos: TempRepo[] = [];
afterEach(() => {
  while (repos.length) repos.pop()?.cleanup();
});

const API_URL = process.env.FLAGSMITH_API_URL ?? "http://localhost:8000";
const PROD_ENV_KEY = process.env.FLAGSMITH_ENVIRONMENT ?? "Qc5m7bw7NjVmdzsNnNpaF5";
const EXPERIMENT_ID = process.env.FLAGGRAD_E2E_EXPERIMENT_ID ?? "3";

describe("Live Self-Hosted Flagsmith E2E (E2E-*)", () => {
  it("E2E-1: flagsmith CLI is v2+ and help exposes feature update --archive, flag get, and api", () => {
    const version = execFileSync("flagsmith", ["--version"], { encoding: "utf8" });
    expect(version).toMatch(/v?([2-9]|\d{2,})\./);

    const updateHelp = execFileSync("flagsmith", ["feature", "update", "--help"], {
      encoding: "utf8",
    });
    expect(updateHelp).toContain("--archive");

    const rootHelp = execFileSync("flagsmith", ["--help"], { encoding: "utf8" });
    expect(rootHelp).toContain("flag");
    expect(rootHelp).toContain("api");
  });

  it("E2E-2: integration evidence bundle exists in tests/fixtures/captured/ with captured provenance", () => {
    const capturedDir = path.resolve(process.cwd(), "tests/fixtures/captured");
    const required = [
      "experiment.json",
      "experiment-results.json",
      "experiments-list.json",
      "environments.json",
      "feature.json",
      "feature-list.json",
      "flag-prod.json",
      "flag-dev.json",
      "dependents.json",
    ];
    for (const file of required) {
      const full = path.join(capturedDir, file);
      expect(fs.existsSync(full), `Missing captured fixture: ${file}`).toBe(true);
      const parsed = JSON.parse(fs.readFileSync(full, "utf8")) as {
        _meta?: { provenance?: string };
      };
      expect(parsed._meta?.provenance).toBe("captured");
    }
  });

  it("E2E-3: experiment inspect against live instance returns normalized completed experiment", async () => {
    const cli = new FlagsmithCli({ apiUrl: API_URL, environment: PROD_ENV_KEY, project: "1" });
    const repo = createTempRepo({ "src/index.ts": "export const x = 1;\n" });
    repos.push(repo);

    const env = await runCliCommand(
      ["experiment", "inspect", EXPERIMENT_ID, "--environment", PROD_ENV_KEY, "--json"],
      { flagsmith: cli, repo: new GitRepo(repo.dir), apiUrl: API_URL, projectId: "1" },
    );

    expect(env.exitCode).toBe(0);
    expect(env.ok).toBe(true);
    expect(env.experiment).toBeDefined();
  });

  it("E2E-4: full graduate --dry-run against live instance reaches non-BLOCKED decision", async () => {
    const repo = createTempRepo({
      "src/checkout.ts":
        "export function run() {\n  return flagsmith.getValue('checkout_v3') === 'B' ? 'fast' : 'slow';\n}\n",
    });
    repos.push(repo);

    const cli = new FlagsmithCli({ apiUrl: API_URL, environment: PROD_ENV_KEY, project: "1" });
    const env = await runCliCommand(
      [
        "graduate",
        "checkout_v3",
        "--experiment",
        EXPERIMENT_ID,
        "--environment",
        PROD_ENV_KEY,
        "--winner",
        "B",
        "--dry-run",
        "--json",
      ],
      { flagsmith: cli, repo: new GitRepo(repo.dir), apiUrl: API_URL, projectId: "1" },
    );

    expect(env.decision).toBeDefined();
    expect(env.decision).not.toBe("BLOCKED");
  });

  it("E2E-4 & WIN-1: live Flagsmith variation where key !== value graduates getExperimentFlag via --winner rollout", async () => {
    const cli = new FlagsmithCli({ apiUrl: API_URL, environment: PROD_ENV_KEY, project: "1" });
    const rawList = (await cli.listExperiments(PROD_ENV_KEY)) as {
      results?: Array<{ id: number; name: string }>;
    };
    const kdExp = rawList.results?.find((e) => e.name === "checkout_key_diff_test");
    expect(kdExp, "Expected seeded checkout_key_diff_test experiment (run npm run seed:demo)").toBeDefined();

    const repo = createTempRepo({
      "src/checkout.ts": [
        "export function renderExpress(flagsmith: any) {",
        "  const flag = flagsmith.getExperimentFlag('checkout_key_diff');",
        "  flagsmith.trackExposureEvent('checkout_key_diff', { value: flag?.value });",
        "  flagsmith.trackEvent('checkout_completed', 1);",
        "  return flag?.value === 'Express CTA' ? 'winner' : 'fallback';",
        "}",
      ].join("\n"),
    });
    repos.push(repo);

    const grad = await runCliCommand(
      [
        "graduate",
        "checkout_key_diff",
        "--experiment",
        String(kdExp!.id),
        "--environment",
        PROD_ENV_KEY,
        "--winner",
        "rollout",
        "--include-diff",
        "--dry-run",
        "--json",
      ],
      { flagsmith: cli, repo: new GitRepo(repo.dir), apiUrl: API_URL, projectId: "1" },
    );

    expect(grad.decision).toBeDefined();
    expect(grad.decision).not.toBe("BLOCKED");
    const addedLines = (grad.plan?.diff ?? [])
      .join("\n")
      .split("\n")
      .filter((l) => l.startsWith("+ "))
      .join("\n");
    expect(addedLines).toContain("return 'winner';");
    expect(addedLines).not.toContain("getExperimentFlag");
    expect(addedLines).not.toContain("trackExposureEvent");
    expect(grad.plan?.conversionEvents?.map((c) => c.eventName)).toContain("checkout_completed");
  });
});
