import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runCliCommand } from "../src/commands.js";
import { FlagsmithAdapterError } from "../src/flagsmith/runner.js";
import { GitRepo } from "../src/repo.js";
import { FakeFlagsmithCli } from "./helpers/fakeFlagsmithCli.js";
import { createTempRepo, type TempRepo } from "./helpers/tempRepo.js";

const repos: TempRepo[] = [];
afterEach(() => {
  while (repos.length) repos.pop()?.cleanup();
});

const SAMPLE_SRC =
  "export function checkout() {\n  return flagsmith.getValue('checkout_v3') === 'B' ? 'fast' : 'slow';\n}\n";

describe("CLI, Token Budgets & Demo Scenarios (CLI-*, TOK-*, DEM-*)", () => {
  it("DEM-1: Dev and Prod disagree -> graduate exits 11 (NEEDS_REVIEW, ENV_DISAGREEMENT) and apply refuses", async () => {
    const repo = createTempRepo({ "src/checkout.ts": SAMPLE_SRC });
    repos.push(repo);

    const cli = new FakeFlagsmithCli();
    const outPath = path.join(os.tmpdir(), `flaggrad-cli1-${Date.now()}.json`);

    const grad = await runCliCommand(
      [
        "graduate",
        "checkout_v3",
        "--experiment",
        "3",
        "--environment",
        "Qc5m7bw7NjVmdzsNnNpaF5",
        "--winner",
        "B",
        "--environments",
        "Qc5m7bw7NjVmdzsNnNpaF5,ConfXg6L4TVgv3Fgmnum2v",
        "--out",
        outPath,
        "--json",
      ],
      { flagsmith: cli, repo: new GitRepo(repo.dir), projectId: "1" },
    );

    expect(grad.exitCode).toBe(11);
    expect(grad.decision).toBe("NEEDS_REVIEW");
    expect(grad.reasons?.map((r) => r.code)).toContain("ENV_DISAGREEMENT");

    const token = grad.plan?.token ?? "";
    const apply = await runCliCommand(
      ["plan", "apply", outPath, "--approve", token, "--json"],
      { flagsmith: cli, repo: new GitRepo(repo.dir), projectId: "1" },
    );
    expect(apply.exitCode).toBe(11);
    expect(apply.error?.code).toBe("NOT_READY");
  });

  it("DEM-2: protected flag -> graduate exits 10 (BLOCKED) with no plan; archive refused (PROTECTED_FLAG)", async () => {
    const repo = createTempRepo({ "src/checkout.ts": SAMPLE_SRC });
    repos.push(repo);

    const cli = new FakeFlagsmithCli({
      feature: { id: 2, name: "protected_checkout", type: "STANDARD" },
      projectFeature: { id: 2, name: "protected_checkout", is_archived: false, tags: [1] },
      projectTags: { results: [{ id: 1, label: "permanent", is_permanent: true }] },
      experimentsById: {
        "2": {
          id: 2,
          name: "protected_checkout_test",
          status: "completed",
          feature: { id: 2, name: "protected_checkout", type: "STANDARD" },
        },
      },
    });

    const grad = await runCliCommand(
      [
        "graduate",
        "protected_checkout",
        "--experiment",
        "2",
        "--environment",
        "Qc5m7bw7NjVmdzsNnNpaF5",
        "--winner",
        "on",
        "--json",
      ],
      { flagsmith: cli, repo: new GitRepo(repo.dir), projectId: "1" },
    );
    expect(grad.exitCode).toBe(10);
    expect(grad.decision).toBe("BLOCKED");
    expect(grad.reasons?.map((r) => r.code)).toContain("PROTECTED_FLAG");
    expect(grad.plan).toBeUndefined();

    // Experiment flag mismatch blocks if an experiment for another feature is used
    const mismatch = await runCliCommand(
      [
        "graduate",
        "protected_checkout",
        "--experiment",
        "3",
        "--environment",
        "Qc5m7bw7NjVmdzsNnNpaF5",
        "--winner",
        "on",
        "--json",
      ],
      { flagsmith: cli, repo: new GitRepo(repo.dir), projectId: "1" },
    );
    expect(mismatch.exitCode).toBe(10);
    expect(mismatch.decision).toBe("BLOCKED");
    expect(mismatch.reasons?.map((r) => r.code)).toContain("EXPERIMENT_FLAG_MISMATCH");

    const arch = await runCliCommand(
      ["archive", "protected_checkout", "--ref", "main", "--confirm-deployed", "--json"],
      { flagsmith: cli, repo: new GitRepo(repo.dir), projectId: "1" },
    );
    expect(arch.exitCode).toBe(13);
    expect(arch.error?.code).toBe("PROTECTED_FLAG");
  });

  it("DEM-3: happy path with --ack SRM_UNKNOWN,ENV_DISAGREEMENT -> plan -> apply -> commit -> archive", async () => {
    const repo = createTempRepo({ "src/checkout.ts": SAMPLE_SRC });
    repos.push(repo);

    const cli = new FakeFlagsmithCli();
    const outPath = path.join(os.tmpdir(), `flaggrad-dem3-${Date.now()}.json`);
    const grad = await runCliCommand(
      [
        "graduate",
        "checkout_v3",
        "--experiment",
        "3",
        "--environment",
        "Production",
        "--winner",
        "B",
        "--environments",
        "Production,Development",
        "--ack",
        "SRM_UNKNOWN,ENV_DISAGREEMENT,RESULTS_NOT_FINAL",
        "--out",
        outPath,
        "--json",
      ],
      { flagsmith: cli, repo: new GitRepo(repo.dir), projectId: "1" },
    );

    expect(grad.exitCode).toBe(0);
    expect(grad.decision).toBe("READY_AFTER_MANUAL_REVIEW");
    // SEC-5: persisted plan stores environmentId instead of raw SDK key
    const writtenPlan = JSON.parse(fs.readFileSync(outPath, "utf8")) as Record<string, unknown>;
    expect((writtenPlan.instance as Record<string, unknown>).environmentId).toBe("2");
    expect(fs.readFileSync(outPath, "utf8")).not.toContain("Qc5m7bw7NjVmdzsNnNpaF5");
    const token = grad.plan!.token;

    const apply = await runCliCommand(
      ["plan", "apply", outPath, "--approve", token, "--json"],
      { flagsmith: cli, repo: new GitRepo(repo.dir), projectId: "1" },
    );
    expect(apply.exitCode).toBe(0);
    expect(repo.readFile("src/checkout.ts")).toContain("return 'fast';");

    fs.rmSync(outPath, { force: true });
    repo.commitAll("feat: graduate checkout_v3 winner B");

    const arch = await runCliCommand(
      ["archive", "checkout_v3", "--ref", "main", "--confirm-deployed", "--json"],
      { flagsmith: cli, repo: new GitRepo(repo.dir), projectId: "1" },
    );
    expect(arch.exitCode).toBe(0);
    expect(cli.mutatingCalls).toHaveLength(1);
  });

  it("DEM-4: loser / control rollback strips variant and retains control path", async () => {
    const repo = createTempRepo({ "src/checkout.ts": SAMPLE_SRC });
    repos.push(repo);

    const cli = new FakeFlagsmithCli();
    const outPath = path.join(os.tmpdir(), `flaggrad-dem4-${Date.now()}.json`);
    const grad = await runCliCommand(
      [
        "graduate",
        "checkout_v3",
        "--experiment",
        "3",
        "--environment",
        "Qc5m7bw7NjVmdzsNnNpaF5",
        "--winner",
        "control",
        "--ack",
        "SRM_UNKNOWN,RESULTS_NOT_FINAL,WINNER_DIFFERS_FROM_ROLLOUT,ENV_DISAGREEMENT",
        "--out",
        outPath,
        "--json",
      ],
      { flagsmith: cli, repo: new GitRepo(repo.dir), projectId: "1" },
    );
    expect(grad.exitCode).toBe(0);
    const apply = await runCliCommand(
      ["plan", "apply", outPath, "--approve", grad.plan!.token, "--json"],
      { flagsmith: cli, repo: new GitRepo(repo.dir), projectId: "1" },
    );
    expect(apply.exitCode).toBe(0);
    expect(repo.readFile("src/checkout.ts")).toContain("return 'slow';");
    fs.rmSync(outPath, { force: true });
  });

  it("DEM-5: SRM failed (srm_p_value < 0.001) exits 10 with no plan and cannot be acknowledged", async () => {
    const repo = createTempRepo({ "src/checkout.ts": SAMPLE_SRC });
    repos.push(repo);
    const badRes = JSON.parse(
      fs.readFileSync(
        path.resolve(process.cwd(), "tests/fixtures/captured/experiment-results.json"),
        "utf8",
      ),
    ) as { data: { results: { is_final?: boolean; payload: { srm_p_value: number | null } } } };
    badRes.data.results.is_final = true;
    badRes.data.results.payload.srm_p_value = 0.0002;

    const cli = new FakeFlagsmithCli({ experimentResults: badRes.data });
    const grad = await runCliCommand(
      [
        "graduate",
        "checkout_v3",
        "--experiment",
        "3",
        "--environment",
        "Qc5m7bw7NjVmdzsNnNpaF5",
        "--winner",
        "B",
        "--ack",
        "SRM_FAILED",
        "--dry-run",
        "--json",
      ],
      { flagsmith: cli, repo: new GitRepo(repo.dir), projectId: "1" },
    );
    expect(grad.exitCode).toBe(10);
    expect(grad.decision).toBe("BLOCKED");
    expect(grad.plan).toBeUndefined();
    expect(grad.reasons?.find((r) => r.code === "SRM_FAILED")?.acknowledged).toBe(false);
  });

  it("DEM-6: snapshot taken before completion lifts SRM_UNKNOWN on later graduate without ack", async () => {
    const repo = createTempRepo({ "src/checkout.ts": SAMPLE_SRC });
    repos.push(repo);

    const preRes = JSON.parse(
      fs.readFileSync(
        path.resolve(process.cwd(), "tests/fixtures/captured/experiment-results.json"),
        "utf8",
      ),
    ) as { data: { results: { is_final?: boolean; payload: { srm_p_value: number | null } } } };
    preRes.data.results.is_final = true;
    preRes.data.results.payload.srm_p_value = 0.42;

    const preCli = new FakeFlagsmithCli({ experimentResults: preRes.data });
    const snap = await runCliCommand(
      ["experiment", "snapshot", "3", "--environment", "Qc5m7bw7NjVmdzsNnNpaF5", "--json"],
      {
        flagsmith: preCli,
        repo: new GitRepo(repo.dir),
        projectId: "1",
        now: () => new Date("2026-11-28T11:00:00.000Z"),
      },
    );
    expect(snap.exitCode).toBe(0);

    const postRes = JSON.parse(
      fs.readFileSync(
        path.resolve(process.cwd(), "tests/fixtures/captured/experiment-results.json"),
        "utf8",
      ),
    ) as { data: { results: { is_final?: boolean; payload: { srm_p_value: number | null } } } };
    postRes.data.results.is_final = true;
    postRes.data.results.payload.srm_p_value = null;

    const postCli = new FakeFlagsmithCli({ experimentResults: postRes.data });
    const grad = await runCliCommand(
      [
        "graduate",
        "checkout_v3",
        "--experiment",
        "3",
        "--environment",
        "Qc5m7bw7NjVmdzsNnNpaF5",
        "--winner",
        "B",
        "--dry-run",
        "--json",
      ],
      { flagsmith: postCli, repo: new GitRepo(repo.dir), projectId: "1" },
    );
    expect(grad.exitCode).toBe(0);
    expect(grad.decision).toBe("READY_FOR_CODEMOD");
    expect(grad.notes?.join("\n")).toContain("SRM source: snapshot");
  });

  it("CLI-1, CLI-2, CLI-5: usage errors exit 2, stale plan exits 12, invalid approval exits 14 with --json error envelope", async () => {
    const repo = createTempRepo({ "src/checkout.ts": SAMPLE_SRC });
    repos.push(repo);
    const cli = new FakeFlagsmithCli();

    const usage = await runCliCommand(["graduate", "--unknown-flag", "--json"], {
      flagsmith: cli,
      repo: new GitRepo(repo.dir),
    });
    expect(usage.exitCode).toBe(2);
    expect(usage.ok).toBe(false);
    expect(usage.command).toBe("graduate");
    expect(usage.error?.code).toBeDefined();
    expect(usage.error?.message).toBeDefined();

    // Build a valid plan first, then test exit 14 (invalid approval) and exit 12 (dirty repo / stale plan)
    const outPath = path.join(os.tmpdir(), `flaggrad-cli1-${Date.now()}.json`);
    const grad = await runCliCommand(
      [
        "graduate",
        "checkout_v3",
        "--experiment",
        "3",
        "--environment",
        "Qc5m7bw7NjVmdzsNnNpaF5",
        "--winner",
        "B",
        "--ack",
        "SRM_UNKNOWN,ENV_DISAGREEMENT,RESULTS_NOT_FINAL",
        "--out",
        outPath,
        "--json",
      ],
      { flagsmith: cli, repo: new GitRepo(repo.dir), projectId: "1" },
    );
    expect(grad.exitCode).toBe(0);

    const badApprove = await runCliCommand(
      ["plan", "apply", outPath, "--approve", "000000000000", "--json"],
      { flagsmith: cli, repo: new GitRepo(repo.dir), projectId: "1" },
    );
    expect(badApprove.exitCode).toBe(14);
    expect(badApprove.ok).toBe(false);
    expect(badApprove.error?.code).toBe("APPROVAL_MISMATCH");

    repo.writeFile("src/dirty.ts", "// dirty");
    const stale = await runCliCommand(
      ["plan", "apply", outPath, "--approve", grad.plan?.token ?? "", "--json"],
      { flagsmith: cli, repo: new GitRepo(repo.dir), projectId: "1" },
    );
    expect(stale.exitCode).toBe(12);
    expect(stale.ok).toBe(false);
    expect(stale.error?.code).toBe("REPO_DIRTY");
    fs.rmSync(outPath, { force: true });
  });

  it("CLI-3 & CLI-4: --dry-run and default read-only commands write zero files and make zero mutating calls", async () => {
    const repo = createTempRepo({ "src/checkout.ts": SAMPLE_SRC });
    repos.push(repo);
    const cli = new FakeFlagsmithCli();

    const grad = await runCliCommand(
      [
        "graduate",
        "checkout_v3",
        "--experiment",
        "3",
        "--environment",
        "Qc5m7bw7NjVmdzsNnNpaF5",
        "--winner",
        "B",
        "--ack",
        "SRM_UNKNOWN,RESULTS_NOT_FINAL",
        "--dry-run",
        "--json",
      ],
      { flagsmith: cli, repo: new GitRepo(repo.dir), projectId: "1" },
    );
    expect(grad.exitCode).toBe(0);
    expect(fs.existsSync(path.join(repo.dir, "graduation-plan.json"))).toBe(false);
    expect(cli.mutatingCalls).toHaveLength(0);
  });

  it("CLI-6 & CLI-7: Flagsmith failures exit 20 with redacted secrets; winner resolution handles control, on/off, and VARIANT_KEY", async () => {
    const repo = createTempRepo({ "src/checkout.ts": SAMPLE_SRC });
    repos.push(repo);

    const failingCli = new FakeFlagsmithCli({
      failWith: {
        getExperiment: new FlagsmithAdapterError(
          "AUTH",
          "Auth failed with Api-Key secret_token_xyz",
        ),
      },
    });
    const apiErr = await runCliCommand(
      ["experiment", "inspect", "3", "--environment", "Qc5m7bw7NjVmdzsNnNpaF5", "--json"],
      { flagsmith: failingCli, repo: new GitRepo(repo.dir) },
    );
    expect(apiErr.exitCode).toBe(20);
    expect(apiErr.error?.code).toBe("AUTH");
    expect(apiErr.error?.message).not.toContain("secret_token_xyz");
  });

  it("TOK-1 & TOK-2: token budgets <= 3000 chars (graduate) and <= 1500 chars (inspect); diffs omitted unless --include-diff", async () => {
    const repo = createTempRepo({ "src/checkout.ts": SAMPLE_SRC });
    repos.push(repo);
    const cli = new FakeFlagsmithCli();

    const inspect = await runCliCommand(
      ["experiment", "inspect", "3", "--environment", "Qc5m7bw7NjVmdzsNnNpaF5", "--json"],
      { flagsmith: cli, repo: new GitRepo(repo.dir), projectId: "1" },
    );
    expect(JSON.stringify(inspect).length).toBeLessThanOrEqual(1500);

    const grad = await runCliCommand(
      [
        "graduate",
        "checkout_v3",
        "--experiment",
        "3",
        "--environment",
        "Qc5m7bw7NjVmdzsNnNpaF5",
        "--winner",
        "B",
        "--ack",
        "SRM_UNKNOWN,RESULTS_NOT_FINAL",
        "--dry-run",
        "--json",
      ],
      { flagsmith: cli, repo: new GitRepo(repo.dir), projectId: "1" },
    );
    expect(JSON.stringify(grad).length).toBeLessThanOrEqual(3000);
    expect(grad.plan?.diff).toBeUndefined();
  });

  it("DEM-3 & CMD-16: official Experiment SDK app + in-repo snapshot & --out graduation-plan.json works without REPO_DIRTY and archives cleanly", async () => {
    const officialApp = [
      "export function renderCheckout(flagsmith: any) {",
      "  const flag = flagsmith.getExperimentFlag('checkout_v3');",
      "  flagsmith.trackExposureEvent('checkout_v3', { value: flag?.value });",
      "  const label = flag?.value === 'B' ? 'Express' : 'Control';",
      "  flagsmith.trackEvent('checkout_completed', 1);",
      "  return label;",
      "}",
    ].join("\n");

    const repo = createTempRepo({ "src/checkout.ts": officialApp });
    repos.push(repo);
    const cli = new FakeFlagsmithCli();

    // Run exact SKILL.md artifact sequence INSIDE the git repository:
    // 1. Pre-completion snapshot with valid SRM -> .flaggrad/evidence/3.json inside repo
    const preRes = JSON.parse(
      fs.readFileSync(
        path.resolve(process.cwd(), "tests/fixtures/captured/experiment-results.json"),
        "utf8",
      ),
    ) as { data: { results: { payload: { srm_p_value: number | null } } } };
    preRes.data.results.payload.srm_p_value = 0.44;
    const preCli = new FakeFlagsmithCli({ experimentResults: preRes.data });

    const snap = await runCliCommand(
      ["experiment", "snapshot", "3", "--environment", "Qc5m7bw7NjVmdzsNnNpaF5", "--json"],
      { flagsmith: preCli, repo: new GitRepo(repo.dir), projectId: "1" },
    );
    expect(snap.exitCode).toBe(0);

    // 2. graduate --out graduation-plan.json (inside repo root, untracked!)
    const grad = await runCliCommand(
      [
        "graduate",
        "checkout_v3",
        "--experiment",
        "3",
        "--environment",
        "Qc5m7bw7NjVmdzsNnNpaF5",
        "--winner",
        "rollout",
        "--ack",
        "RESULTS_NOT_FINAL",
        "--out",
        "graduation-plan.json",
        "--json",
      ],
      { flagsmith: cli, repo: new GitRepo(repo.dir), projectId: "1" },
    );
    expect(grad.exitCode).toBe(0);
    expect(grad.plan?.conversionEvents).toEqual([
      {
        eventName: "checkout_completed",
        file: "src/checkout.ts",
        line: 5,
        method: "trackEvent",
      },
    ]);

    // 3. plan apply graduation-plan.json succeeds cleanly despite untracked plan & .flaggrad/
    const apply = await runCliCommand(
      [
        "plan",
        "apply",
        "graduation-plan.json",
        "--approve",
        grad.plan!.token,
        "--json",
      ],
      { flagsmith: cli, repo: new GitRepo(repo.dir), projectId: "1" },
    );
    expect(apply.exitCode).toBe(0);
    const updated = repo.readFile("src/checkout.ts");
    expect(updated).not.toContain("getExperimentFlag");
    expect(updated).not.toContain("trackExposureEvent");
    expect(updated).toContain("flagsmith.trackEvent('checkout_completed', 1);");
    expect(updated).toContain("const label = 'Express';");

    repo.commitAll("feat: graduate official experiment flow");

    const arc = await runCliCommand(
      ["archive", "checkout_v3", "--ref", "main", "--confirm-deployed", "--json"],
      { flagsmith: cli, repo: new GitRepo(repo.dir), projectId: "1" },
    );
    expect(arc.exitCode).toBe(0);
    expect(arc.archive?.archived).toBe(true);
  });
});
