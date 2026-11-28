import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runCliCommand } from "../src/commands.js";
import { GitRepo } from "../src/repo.js";
import { buildSanitizedVerifyEnv, parseVerifyCommand } from "../src/verify.js";
import { FakeFlagsmithCli } from "./helpers/fakeFlagsmithCli.js";
import { createTempRepo, type TempRepo } from "./helpers/tempRepo.js";

const repos: TempRepo[] = [];
afterEach(() => {
  while (repos.length) repos.pop()?.cleanup();
});

const ORIG_SRC =
  "export function run() {\n  return flagsmith.getValue('checkout_v3') === 'B' ? 'fast' : 'slow';\n}\n";

describe("Verify Execution & Rollback (VER-*, DEM-7)", () => {
  it("VER-1 & DEM-7: failing --verify restores every file byte-for-byte + mode and exits 15 with truncated tail", async () => {
    const repo = createTempRepo({
      "src/checkout.ts": ORIG_SRC,
      "package.json": JSON.stringify({
        name: "verify-fail-app",
        type: "module",
        scripts: {
          test: "node -e \"for (let i = 1; i <= 55; i++) console.error('err-line-' + i + ' Api-Key ser.secret123456'); process.exit(1);\"",
        },
      }),
    });
    repos.push(repo);

    // Ensure executable permissions survive apply + rollback cleanly (committed on HEAD)
    const srcPath = path.join(repo.dir, "src/checkout.ts");
    fs.chmodSync(srcPath, 0o755);
    repo.commitAll("chmod 755 checkout.ts");

    const cli = new FakeFlagsmithCli();
    const outPath = path.join(os.tmpdir(), `flaggrad-ver1-${Date.now()}.json`);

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
        "--out",
        outPath,
        "--json",
      ],
      { flagsmith: cli, repo: new GitRepo(repo.dir), projectId: "1" },
    );
    expect(grad.exitCode).toBe(0);

    const apply = await runCliCommand(
      [
        "plan",
        "apply",
        outPath,
        "--approve",
        grad.plan!.token,
        "--verify",
        "npm test",
        "--json",
      ],
      {
        flagsmith: cli,
        repo: new GitRepo(repo.dir),
        projectId: "1",
        repoRoot: repo.dir,
      },
    );

    expect(apply.exitCode).toBe(15);
    expect(apply.ok).toBe(false);
    expect(apply.error?.code).toBe("VERIFY_FAILED");
    expect(apply.verify?.passed).toBe(false);
    expect((apply.verify?.outputTail ?? []).length).toBeLessThanOrEqual(40);
    expect((apply.verify?.outputTail ?? []).join("\n")).not.toContain("ser.secret123456");

    // Restored byte-for-byte including executable permission bit
    expect(repo.readFile("src/checkout.ts")).toBe(ORIG_SRC);
    expect(fs.statSync(srcPath).mode & 0o777).toBe(0o755);
    expect(cli.mutatingCalls).toHaveLength(0);
    fs.rmSync(outPath, { force: true });
  });

  it("VER-2: --verify rejects shell operators (exit 2) and strips FLAGSMITH_* and secret env vars", async () => {
    expect(() => parseVerifyCommand("npm test && rm -rf /")).toThrow();
    expect(() => parseVerifyCommand("npm test | cat")).toThrow();
    expect(() => parseVerifyCommand("npm test; echo hi")).toThrow();

    const sanitized = buildSanitizedVerifyEnv({
      PATH: "/usr/bin",
      HOME: "/home/test",
      FLAGSMITH_API_URL: "http://localhost:8000",
      FLAGSMITH_API_KEY_localhost_8000: "secret",
      MY_API_TOKEN: "tok",
      DB_PASSWORD: "pw",
      SAFE_FLAG: "1",
    });
    expect(sanitized.PATH).toBe("/usr/bin");
    expect(sanitized.SAFE_FLAG).toBe("1");
    expect(sanitized.FLAGSMITH_API_URL).toBeUndefined();
    expect(sanitized.FLAGSMITH_API_KEY_localhost_8000).toBeUndefined();
    expect(sanitized.MY_API_TOKEN).toBeUndefined();
    expect(sanitized.DB_PASSWORD).toBeUndefined();

    const repo = createTempRepo({ "src/a.ts": "export const a = 1;\n" });
    repos.push(repo);
    const bad = await runCliCommand(
      ["plan", "apply", "p.json", "--approve", "abc", "--verify", "npm test && ls", "--json"],
      { flagsmith: new FakeFlagsmithCli(), repo: new GitRepo(repo.dir) },
    );
    expect(bad.exitCode).toBe(2);
    expect(bad.error?.code).toBe("USAGE_ERROR");
  });

  it.todo("VER-3 [P1]: optional tsc --noEmit before/after error count delta in decision record");
  it.todo("VER-4 [P1]: newlyUnusedSymbols hints recorded in plan and never modified");
});
