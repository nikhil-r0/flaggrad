import { afterEach, describe, expect, it } from "vitest";
import { evaluateArchivePreconditions } from "../src/archive.js";
import { runCliCommand } from "../src/commands.js";
import { GitRepo } from "../src/repo.js";
import { scanSources } from "../src/scanner.js";
import type { FlagEvidence } from "../src/types.js";
import { FakeFlagsmithCli } from "./helpers/fakeFlagsmithCli.js";
import { createTempRepo, type TempRepo } from "./helpers/tempRepo.js";

const repos: TempRepo[] = [];
afterEach(() => {
  while (repos.length) repos.pop()?.cleanup();
});

function baseFlag(overrides: Partial<FlagEvidence> = {}): FlagEvidence {
  return {
    id: 3,
    name: "checkout_v3",
    type: "multivariate",
    archived: false,
    tags: { status: "verified", tags: [] },
    variants: ["control", "B"],
    ...overrides,
  };
}

describe("Archive Guard & Ref Verification (ARC-*)", () => {
  it("ARC-1: archive is refused without --confirm-deployed", () => {
    const scan = scanSources([{ path: "src/app.ts", content: "export const x = 1;" }], {
      flagKey: "checkout_v3",
    });
    const res = evaluateArchivePreconditions({
      flag: baseFlag(),
      ref: "main",
      commit: "abc123",
      filesScanned: 1,
      scan,
      confirmDeployed: false,
      repoVerified: true,
    });
    expect(res.allowed).toBe(false);
    expect(res.refusalCode).toBe("DEPLOY_NOT_CONFIRMED");
  });

  it("ARC-1 & ARC-2: pre-deploy check reports REFERENCES_REMAIN when references exist even without --confirm-deployed", () => {
    const withRef = scanSources(
      [{ path: "src/app.ts", content: "if (flagsmith.hasFeature('checkout_v3')) {}" }],
      { flagKey: "checkout_v3" },
    );
    const res = evaluateArchivePreconditions({
      flag: baseFlag(),
      ref: "main",
      commit: "abc123",
      filesScanned: 1,
      scan: withRef,
      confirmDeployed: false,
      repoVerified: true,
    });
    expect(res.allowed).toBe(false);
    expect(res.refusalCode).toBe("REFERENCES_REMAIN");
  });

  it("ARC-2: archive is refused while production OR test references remain", () => {
    const withTestRef = scanSources(
      [
        { path: "src/app.ts", content: "export const x = 'B';" },
        { path: "tests/app.test.ts", content: "if (flagsmith.hasFeature('checkout_v3')) {}" },
      ],
      { flagKey: "checkout_v3" },
    );
    const res = evaluateArchivePreconditions({
      flag: baseFlag(),
      ref: "main",
      commit: "abc123",
      filesScanned: 2,
      scan: withTestRef,
      confirmDeployed: true,
      repoVerified: true,
    });
    expect(res.allowed).toBe(false);
    expect(res.refusalCode).toBe("REFERENCES_REMAIN");
  });

  it("ARC-3: text mentions alone do not block and are reported as warnings", () => {
    const scan = scanSources(
      [{ path: "README.md", content: "Historical note on checkout_v3" }],
      { flagKey: "checkout_v3" },
    );
    const res = evaluateArchivePreconditions({
      flag: baseFlag(),
      ref: "main",
      commit: "abc123",
      filesScanned: 1,
      scan,
      confirmDeployed: true,
      repoVerified: true,
    });
    expect(res.allowed).toBe(true);
    expect(res.warnings.length).toBeGreaterThan(0);
  });

  it("ARC-4 & ARC-5: protected flags and already-archived flags are refused after fresh metadata fetch", async () => {
    const repo = createTempRepo({ "src/app.ts": "export const ok = true;\n" });
    repos.push(repo);

    const protectedCli = new FakeFlagsmithCli({
      projectFeature: { id: 2, name: "protected_checkout", is_archived: false, tags: [1] },
      projectTags: { results: [{ id: 1, label: "permanent", is_permanent: true }] },
    });
    const protEnv = await runCliCommand(
      ["archive", "protected_checkout", "--ref", "main", "--confirm-deployed", "--json"],
      { flagsmith: protectedCli, repo: new GitRepo(repo.dir), projectId: "1" },
    );
    expect(protEnv.exitCode).toBe(13);
    expect(protEnv.error?.code).toBe("PROTECTED_FLAG");
    expect(protectedCli.mutatingCalls).toHaveLength(0);

    const archivedCli = new FakeFlagsmithCli({
      projectFeature: { id: 3, name: "checkout_v3", is_archived: true, tags: [] },
      projectTags: { results: [] },
    });
    const archEnv = await runCliCommand(
      ["archive", "checkout_v3", "--ref", "main", "--confirm-deployed", "--json"],
      { flagsmith: archivedCli, repo: new GitRepo(repo.dir), projectId: "1" },
    );
    expect(archEnv.exitCode).toBe(13);
    expect(archEnv.error?.code).toBe("ALREADY_ARCHIVED");
    expect(archivedCli.mutatingCalls).toHaveLength(0);

    const unknownTagCli = new FakeFlagsmithCli({
      projectFeature: { id: 3, name: "checkout_v3", is_archived: false, tags: [999] },
      projectTags: { results: [] },
    });
    const unknownTagEnv = await runCliCommand(
      ["archive", "checkout_v3", "--ref", "main", "--confirm-deployed", "--json"],
      { flagsmith: unknownTagCli, repo: new GitRepo(repo.dir), projectId: "1" },
    );
    expect(unknownTagEnv.exitCode).toBe(13);
    expect(unknownTagEnv.error?.code).toBe("PROTECTED_FLAG");
    expect(unknownTagCli.mutatingCalls).toHaveLength(0);
  });

  it("ARC-6 & ARC-7: reads content at --ref (ignoring uncommitted working-tree edits) and records scope limitation", async () => {
    const repo = createTempRepo({
      "src/checkout.ts": "export const v = flagsmith.getValue('checkout_v3') === 'B' ? 1 : 2;\n",
    });
    repos.push(repo);

    // Clean working tree locally without committing: --ref main still has the reference!
    repo.writeFile("src/checkout.ts", "export const v = 1;\n");

    const cli = new FakeFlagsmithCli();
    const refused = await runCliCommand(
      ["archive", "checkout_v3", "--ref", "main", "--confirm-deployed", "--json"],
      { flagsmith: cli, repo: new GitRepo(repo.dir), projectId: "1" },
    );
    expect(refused.exitCode).toBe(13);
    expect(refused.error?.code).toBe("REFERENCES_REMAIN");
    expect(cli.mutatingCalls).toHaveLength(0);

    // Now commit the clean file -> archive succeeds and reports ref, commit, filesScanned, and scope note
    const cleanSha = repo.commitAll("remove checkout_v3");
    const ok = await runCliCommand(
      ["archive", "checkout_v3", "--ref", "main", "--confirm-deployed", "--json"],
      { flagsmith: cli, repo: new GitRepo(repo.dir), projectId: "1" },
    );
    expect(ok.exitCode).toBe(0);
    expect(ok.archive?.commit).toBe(cleanSha);
    expect(ok.archive?.filesScanned).toBeGreaterThan(0);
    expect(ok.archive?.scopeNote.toLowerCase()).toContain("other repositories");
  });

  it("ARC-8: non-repository path yields NO_REPOSITORY_VERIFIED refusal", async () => {
    const env = await runCliCommand(
      ["archive", "checkout_v3", "--ref", "main", "--confirm-deployed", "--repo", "/nonexistent-flaggrad-repo", "--json"],
      { flagsmith: new FakeFlagsmithCli(), repo: new GitRepo("/nonexistent-flaggrad-repo"), projectId: "1" },
    );
    expect(env.exitCode).toBe(13);
    expect(env.error?.code).toBe("NO_REPOSITORY_VERIFIED");
  });

  it("ARC-9: exactly one mutating archive call on success; zero mutating calls on refusal or --dry-run", async () => {
    const repo = createTempRepo({ "src/checkout.ts": "export const v = 'B';\n" });
    repos.push(repo);

    const cli = new FakeFlagsmithCli();
    const dry = await runCliCommand(
      ["archive", "checkout_v3", "--ref", "main", "--confirm-deployed", "--dry-run", "--json"],
      { flagsmith: cli, repo: new GitRepo(repo.dir), projectId: "1" },
    );
    expect(dry.exitCode).toBe(0);
    expect(cli.mutatingCalls).toHaveLength(0);

    const live = await runCliCommand(
      ["archive", "checkout_v3", "--ref", "main", "--confirm-deployed", "--json"],
      { flagsmith: cli, repo: new GitRepo(repo.dir), projectId: "1" },
    );
    expect(live.exitCode).toBe(0);
    expect(cli.mutatingCalls).toHaveLength(1);
    expect(cli.mutatingCalls[0]?.method).toBe("archiveFeature");
  });
});
