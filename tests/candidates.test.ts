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

describe("Experiment Graduation Candidates Backlog (CND-*)", () => {
  it("CND-1 & CND-2: lists completed experiments with hazard-first classification and zero mutating calls", async () => {
    const repo = createTempRepo({
      "src/a.ts":
        "export const x = flagsmith.getValue('archived_ref_flag') === 'B' ? 1 : 2;\nexport const y = flagsmith.getValue('ready_flag') === 'B' ? 3 : 4;\n",
    });
    repos.push(repo);

    const cli = new FakeFlagsmithCli({
      experimentsList: {
        results: [
          {
            id: 10,
            status: "completed",
            rollout_decision: "variant",
            rollout_variant: 10,
            feature: {
              id: 10,
              name: "ready_flag",
              type: "MULTIVARIATE",
              multivariate_options: [{ id: 10, key: "B", string_value: "B" }],
            },
          },
          {
            id: 11,
            status: "completed",
            rollout_decision: "variant",
            rollout_variant: 11,
            feature: {
              id: 11,
              name: "archived_ref_flag",
              type: "MULTIVARIATE",
              multivariate_options: [{ id: 11, key: "B", string_value: "B" }],
            },
          },
          {
            id: 12,
            status: "running",
            feature: { id: 12, name: "running_flag", type: "MULTIVARIATE" },
          },
        ],
      },
      featureList: {
        results: [
          { id: 10, name: "ready_flag", is_archived: false, tags: [] },
          { id: 11, name: "archived_ref_flag", is_archived: true, tags: [] },
        ],
      },
    });

    const res = await runCliCommand(
      ["candidates", "--environment", "Qc5m7bw7NjVmdzsNnNpaF5", "--json"],
      { flagsmith: cli, repo: new GitRepo(repo.dir), projectId: "1" },
    );

    expect(res.exitCode).toBe(0);
    expect(res.ok).toBe(true);
    expect(cli.mutatingCalls).toHaveLength(0);
    expect(res.candidates).toHaveLength(2); // running excluded unless --all
    // Archived-but-referenced hazard must come BEFORE ready_to_graduate
    expect(res.candidates![0]?.flag).toBe("archived_ref_flag");
    expect(res.candidates![0]?.state).toBe("archived_but_referenced");
    expect(res.candidates![1]?.flag).toBe("ready_flag");
    expect(res.candidates![1]?.state).toBe("ready_to_graduate");

    const withRunning = await runCliCommand(
      ["candidates", "--environment", "Qc5m7bw7NjVmdzsNnNpaF5", "--all", "--json"],
      { flagsmith: cli, repo: new GitRepo(repo.dir), projectId: "1" },
    );
    expect(withRunning.candidates).toHaveLength(3);
  });

  it("CND-3: unavailable experiments list returns typed API_ERROR instead of inferring", async () => {
    const repo = createTempRepo({ "src/a.ts": "export const a = 1;\n" });
    repos.push(repo);

    const cli = new FakeFlagsmithCli({
      failWith: {
        listExperiments: new FlagsmithAdapterError("API_ERROR", "404 Not Found"),
      },
    });
    const res = await runCliCommand(
      ["candidates", "--environment", "Qc5m7bw7NjVmdzsNnNpaF5", "--json"],
      { flagsmith: cli, repo: new GitRepo(repo.dir), projectId: "1" },
    );
    expect(res.exitCode).toBe(20);
    expect(res.error?.code).toBe("API_ERROR");
  });

  it.todo("TOK-3 [P1]: candidates --json <= 2000 characters for five experiments");
});
