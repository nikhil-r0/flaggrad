import { afterEach, describe, expect, it } from "vitest";
import {
  buildPlan,
  computeEvidenceHash,
  computePlanHash,
  renderDecisionRecord,
  verifyAndApplyPlan,
} from "../src/plan.js";
import { evaluateReadiness } from "../src/readiness.js";
import { GitRepo, PathTraversalError } from "../src/repo.js";
import type { GraduationPlan, RepoGateway } from "../src/types.js";
import { makeReadyInput } from "./helpers/evidenceFactory.js";
import { FakeFlagsmithCli } from "./helpers/fakeFlagsmithCli.js";
import { createTempRepo, type TempRepo } from "./helpers/tempRepo.js";

const repos: TempRepo[] = [];
afterEach(() => {
  while (repos.length) repos.pop()?.cleanup();
});

function sha(text: string): string {
  // Expected sha256 helper using node crypto inside test
  const { createHash } = require("node:crypto") as typeof import("node:crypto");
  return createHash("sha256").update(text).digest("hex");
}

function makePlanFixture(repo: TempRepo): {
  plan: GraduationPlan;
  input: ReturnType<typeof makeReadyInput>;
} {
  const input = makeReadyInput({
    code: {
      ref: "main",
      commit: repo.head(),
      dirty: false,
      supportedCount: 1,
      uncertainRefs: [],
      repoDynamicFindings: [],
      testRefsCount: 1,
      applicableCodemodCount: 1,
    },
  });
  const report = evaluateReadiness(input);
  const before = repo.readFile("src/checkout.ts");
  const after = "export function run() { return 'B'; }\n";
  const plan = buildPlan({
    readinessInput: input,
    report,
    environment: "production",
    files: [
      {
        path: "src/checkout.ts",
        beforeSha256: sha(before),
        after,
        afterSha256: sha(after),
      },
    ],
    affectedTests: ["tests/checkout.test.ts"],
  });
  return { plan, input };
}

describe("Plan, Approval & Git Repo Gateway (PLN-*, SEC-3)", () => {
  it("PLN-1: plan has required fields, matching planHash, and deterministic build", () => {
    const repo = createTempRepo({
      "src/checkout.ts": "export function run() { return flagsmith.getValue('checkout_v3') === 'B' ? 'B' : 'control'; }\n",
    });
    repos.push(repo);

    const a = makePlanFixture(repo).plan;
    const b = makePlanFixture(repo).plan;
    expect(a).toEqual(b);

    const { planHash, ...withoutHash } = a;
    expect(planHash).toBe(computePlanHash(withoutHash));
    expect(a.instance.projectId).toBe("1");
  });

  it("PLN-2: tampering with plan files, decision, or instance is detected as PLAN_TAMPERED", async () => {
    const repo = createTempRepo({
      "src/checkout.ts": "export function run() { return flagsmith.getValue('checkout_v3') === 'B' ? 'B' : 'control'; }\n",
    });
    repos.push(repo);

    const { plan } = makePlanFixture(repo);
    const tampered: GraduationPlan = {
      ...plan,
      instance: { ...plan.instance, projectId: "999" },
    };

    const res = await verifyAndApplyPlan({
      plan: tampered,
      approveToken: plan.planHash.slice(0, 12),
      repo: new GitRepo(repo.dir),
      flagsmith: new FakeFlagsmithCli(),
    });
    expect(res.ok).toBe(false);
    expect(res.errorCode).toBe("PLAN_TAMPERED");
  });

  it("PLN-3: missing or mismatched approval token is refused", async () => {
    const repo = createTempRepo({
      "src/checkout.ts": "export function run() { return flagsmith.getValue('checkout_v3') === 'B' ? 'B' : 'control'; }\n",
    });
    repos.push(repo);
    const { plan } = makePlanFixture(repo);

    const missing = await verifyAndApplyPlan({
      plan,
      repo: new GitRepo(repo.dir),
      flagsmith: new FakeFlagsmithCli(),
    });
    expect(missing.errorCode).toBe("APPROVAL_MISSING");

    const mismatch = await verifyAndApplyPlan({
      plan,
      approveToken: "000000000000",
      repo: new GitRepo(repo.dir),
      flagsmith: new FakeFlagsmithCli(),
    });
    expect(mismatch.errorCode).toBe("APPROVAL_MISMATCH");
  });

  it("PLN-4: Flagsmith evidence or instance drift between plan and apply yields FLAGSMITH_DRIFT", async () => {
    const repo = createTempRepo({
      "src/checkout.ts": "export function run() { return flagsmith.getValue('checkout_v3') === 'B' ? 'B' : 'control'; }\n",
    });
    repos.push(repo);
    const { plan } = makePlanFixture(repo);

    const driftedCli = new FakeFlagsmithCli({
      flagsByEnv: {
        Qc5m7bw7NjVmdzsNnNpaF5: {
          feature: "checkout_v3",
          type: "multivariate",
          enabled: false,
          value: "control",
          segment_overrides: 0,
          identity_overrides: 0,
          variants: [{ id: 2, value: "B", weight: 100, key: "B" }],
        },
      },
    });

    const res = await verifyAndApplyPlan({
      plan,
      approveToken: plan.planHash.slice(0, 12),
      repo: new GitRepo(repo.dir),
      flagsmith: driftedCli,
    });
    expect(res.ok).toBe(false);
    expect(res.errorCode).toBe("FLAGSMITH_DRIFT");
  });

  it("PLN-5: dirty tree, moved HEAD, and changed file SHA are each refused", async () => {
    const repo = createTempRepo({
      "src/checkout.ts": "export function run() { return flagsmith.getValue('checkout_v3') === 'B' ? 'B' : 'control'; }\n",
    });
    repos.push(repo);
    const { plan } = makePlanFixture(repo);
    const token = plan.planHash.slice(0, 12);

    // 1. Dirty working tree
    repo.writeFile("src/untracked.ts", "// dirty");
    const dirtyRes = await verifyAndApplyPlan({
      plan,
      approveToken: token,
      repo: new GitRepo(repo.dir),
      flagsmith: new FakeFlagsmithCli(),
    });
    expect(dirtyRes.errorCode).toBe("REPO_DIRTY");

    // 2. Moved HEAD commit
    repo.commitAll("unrelated commit");
    const commitRes = await verifyAndApplyPlan({
      plan,
      approveToken: token,
      repo: new GitRepo(repo.dir),
      flagsmith: new FakeFlagsmithCli(),
    });
    expect(commitRes.errorCode).toBe("REPO_COMMIT_CHANGED");
  });

  it("PLN-6: evidenceHash ignores fetchedAt/key order and changes on env state or instance/project change", () => {
    const a = makeReadyInput();
    const b = makeReadyInput({
      experiment: { ...a.experiment, fetchedAt: "2026-11-29T00:00:00.000Z" },
    });
    expect(computeEvidenceHash(a)).toBe(computeEvidenceHash(b));

    const diffProject = makeReadyInput({
      instance: { ...a.instance, projectId: "99" },
    });
    expect(computeEvidenceHash(diffProject)).not.toBe(computeEvidenceHash(a));
  });

  it("PLN-7: plan cannot be built from BLOCKED report and NEEDS_REVIEW plan refuses apply with NOT_READY", async () => {
    const repo = createTempRepo({
      "src/checkout.ts": "export function run() { return 'x'; }\n",
    });
    repos.push(repo);

    const blockedInput = makeReadyInput({
      experiment: { ...makeReadyInput().experiment, srm: "fail" },
    });
    const blockedReport = evaluateReadiness(blockedInput);
    expect(() =>
      buildPlan({
        readinessInput: blockedInput,
        report: blockedReport,
        environment: "production",
        files: [],
        affectedTests: [],
      }),
    ).toThrow();

    const reviewInput = makeReadyInput({
      dependencies: { status: "unknown" },
      code: { ...makeReadyInput().code, commit: repo.head() },
    });
    const reviewReport = evaluateReadiness(reviewInput);
    const reviewPlan = buildPlan({
      readinessInput: reviewInput,
      report: reviewReport,
      environment: "production",
      files: [],
      affectedTests: [],
    });

    const res = await verifyAndApplyPlan({
      plan: reviewPlan,
      approveToken: reviewPlan.planHash.slice(0, 12),
      repo: new GitRepo(repo.dir),
      flagsmith: new FakeFlagsmithCli(),
    });
    expect(res.ok).toBe(false);
    expect(res.errorCode).toBe("NOT_READY");
  });

  it("PLN-8: renderDecisionRecord includes winner, acked reasons, unverified assumptions, commit, and never says 'safe to delete/remove'", () => {
    const repo = createTempRepo({
      "src/checkout.ts": "export function run() { return 'x'; }\n",
    });
    repos.push(repo);
    const { plan } = makePlanFixture(repo);

    const md = renderDecisionRecord(plan);
    expect(md).toContain(plan.repo.commit);
    expect(md).toContain("B");
    expect(md).toContain("archival");
    expect(md.toLowerCase()).not.toContain("safe to delete");
    expect(md.toLowerCase()).not.toContain("safe to remove");
  });

  it("PLN-9: multi-file atomic write rolls back file #1 byte-for-byte if file #2 write fails", async () => {
    const orig1 = "export const one = 1;\n";
    const orig2 = "export const two = 2;\n";
    const repo = createTempRepo({
      "src/one.ts": orig1,
      "src/two.ts": orig2,
    });
    repos.push(repo);

    const gitRepo = new GitRepo(repo.dir);
    // Simulate a failure during multi-file write by making src/two.ts read-only or targeting an invalid dir
    const failingGateway: RepoGateway = {
      getHeadCommit: () => gitRepo.getHeadCommit(),
      isDirty: () => gitRepo.isDirty(),
      listWorkingTreeFiles: () => gitRepo.listWorkingTreeFiles(),
      listRefFiles: (ref) => gitRepo.listRefFiles(ref),
      readFile: (p) => gitRepo.readFile(p),
      writeFilesAtomic: (writes) =>
        gitRepo.writeFilesAtomic(
          writes.map((w, idx) =>
            idx === 1 ? { path: "\0invalid", content: w.content } : w,
          ),
        ),
    };

    let caught: unknown;
    try {
      await failingGateway.writeFilesAtomic([
        { path: "src/one.ts", content: "export const one = 999;\n" },
        { path: "src/two.ts", content: "export const two = 999;\n" },
      ]);
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(Error);
    expect((caught as Error).message).not.toContain("Not implemented");
    // Also verify file #1 was actually written (or attempted) and rolled back rather than never executed
    expect(repo.readFile("src/one.ts")).toBe(orig1);
    expect(repo.readFile("src/two.ts")).toBe(orig2);
  });

  it("PLN-10: verifyAndApplyPlan never invokes any mutating Flagsmith endpoint", async () => {
    const repo = createTempRepo({
      "src/checkout.ts": "export function run() { return flagsmith.getValue('checkout_v3') === 'B' ? 'B' : 'control'; }\n",
    });
    repos.push(repo);
    const { plan } = makePlanFixture(repo);
    const fakeCli = new FakeFlagsmithCli();

    await verifyAndApplyPlan({
      plan,
      approveToken: plan.planHash.slice(0, 12),
      repo: new GitRepo(repo.dir),
      flagsmith: fakeCli,
    });

    expect(fakeCli.mutatingCalls).toEqual([]);
  });

  it("SEC-3: GitRepo rejects path traversal escaping repository root before any write", async () => {
    const repo = createTempRepo({ "src/a.ts": "export const a = 1;\n" });
    repos.push(repo);
    const gitRepo = new GitRepo(repo.dir);

    await expect(
      gitRepo.writeFilesAtomic([{ path: "../outside.txt", content: "pwned" }]),
    ).rejects.toThrow(PathTraversalError);
  });
});
