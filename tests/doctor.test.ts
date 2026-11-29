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

describe("FlagGrad Doctor (DOC-*)", () => {
  it("DOC-1 & DOC-2: every check returns status + actionable hint, fails with exit 16 when broken, and makes zero mutating calls", async () => {
    const repo = createTempRepo({ "src/a.ts": "export const a = 1;\n" });
    repos.push(repo);

    const prevKey = process.env.FLAGSMITH_API_KEY_localhost_8000;
    process.env.FLAGSMITH_API_KEY_localhost_8000 = "super_secret_seed_value_12345";
    try {
      const okCli = new FakeFlagsmithCli();
      const passRes = await runCliCommand(["doctor", "--json"], {
        flagsmith: okCli,
        repo: new GitRepo(repo.dir),
        apiUrl: "http://localhost:8000",
        projectId: "1",
      });
      expect(passRes.exitCode).toBe(0);
      expect(passRes.ok).toBe(true);
      expect(passRes.checks?.length).toBeGreaterThanOrEqual(4);
      expect(okCli.mutatingCalls).toHaveLength(0);

      const badCli = new FakeFlagsmithCli({
        failWith: {
          getCliVersion: new FlagsmithAdapterError("CLI_TOO_OLD", "flagsmith v1.8.0 too old"),
        },
      });
      const failRes = await runCliCommand(["doctor", "--json"], {
        flagsmith: badCli,
        repo: new GitRepo(repo.dir),
        apiUrl: "http://localhost:8000",
        projectId: "1",
      });
      expect(failRes.exitCode).toBe(16);
      expect(failRes.ok).toBe(false);
      const cliCheck = failRes.checks?.find((c) => c.id === "cli.version");
      expect(cliCheck?.status).toBe("fail");
      expect(cliCheck?.hint).toBeTruthy();
      expect(badCli.mutatingCalls).toHaveLength(0);
    } finally {
      if (prevKey === undefined) delete process.env.FLAGSMITH_API_KEY_localhost_8000;
      else process.env.FLAGSMITH_API_KEY_localhost_8000 = prevKey;
    }
  });

  it("DOC-3: credential values never appear in doctor output; only variable name and set/unset state", async () => {
    const repo = createTempRepo({ "src/a.ts": "export const a = 1;\n" });
    repos.push(repo);

    const secret = "ser_very_secret_doctor_credential_xyz";
    const prevKey = process.env.FLAGSMITH_API_KEY_localhost_8000;
    process.env.FLAGSMITH_API_KEY_localhost_8000 = secret;
    try {
      const res = await runCliCommand(["doctor", "--json"], {
        flagsmith: new FakeFlagsmithCli(),
        repo: new GitRepo(repo.dir),
        apiUrl: "http://localhost:8000",
        projectId: "1",
      });
      const serialized = JSON.stringify(res);
      expect(serialized).toContain("FLAGSMITH_API_KEY_localhost_8000");
      expect(serialized).not.toContain(secret);
    } finally {
      if (prevKey === undefined) delete process.env.FLAGSMITH_API_KEY_localhost_8000;
      else process.env.FLAGSMITH_API_KEY_localhost_8000 = prevKey;
    }
  });

  it.todo("DOC-4 [P1]: warns when CLI or Flagsmith versions differ from tested table");
  it("DOC-5: reports whether Experimentation has a warehouse connection via warehouse-connections endpoint", async () => {
    const repo = createTempRepo({ "src/a.ts": "export const a = 1;\n" });
    repos.push(repo);

    const prevKey = process.env.FLAGSMITH_API_KEY_localhost_8000;
    process.env.FLAGSMITH_API_KEY_localhost_8000 = "mock_wh_check_key_1234";
    try {
      const emptyWhCli = new FakeFlagsmithCli({
        warehouseConnections: { count: 0, results: [] },
      });
      const resEmpty = await runCliCommand(
        ["doctor", "--environment", "Production", "--json"],
        { flagsmith: emptyWhCli, repo: new GitRepo(repo.dir), projectId: "1" },
      );
      expect(resEmpty.exitCode).toBe(0);
      const emptyCheck = resEmpty.checks?.find(
        (c) => c.id === "experimentation.warehouse",
      );
      expect(emptyCheck?.status).toBe("warn");

      const configuredWhCli = new FakeFlagsmithCli({
        warehouseConnections: { count: 1, results: [{ id: 1, type: "flagsmith_database" }] },
      });
      const resPass = await runCliCommand(
        ["doctor", "--environment", "Production", "--json"],
        { flagsmith: configuredWhCli, repo: new GitRepo(repo.dir), projectId: "1" },
      );
      expect(resPass.exitCode).toBe(0);
      const passCheck = resPass.checks?.find(
        (c) => c.id === "experimentation.warehouse",
      );
      expect(passCheck?.status).toBe("pass");
      expect(configuredWhCli.mutatingCalls).toHaveLength(0);
    } finally {
      if (prevKey === undefined) delete process.env.FLAGSMITH_API_KEY_localhost_8000;
      else process.env.FLAGSMITH_API_KEY_localhost_8000 = prevKey;
    }
  });
});
