import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runCliCommand } from "../src/commands.js";
import { buildPlan } from "../src/plan.js";
import { evaluateReadiness } from "../src/readiness.js";
import { GitRepo } from "../src/repo.js";
import { renderPlanHtmlReport } from "../src/report.js";
import { makeReadyInput } from "./helpers/evidenceFactory.js";
import { FakeFlagsmithCli } from "./helpers/fakeFlagsmithCli.js";
import { createTempRepo, type TempRepo } from "./helpers/tempRepo.js";

const repos: TempRepo[] = [];
afterEach(() => {
  while (repos.length) repos.pop()?.cleanup();
});

describe("HTML Review Report (RPT-*)", () => {
  it("RPT-1 & RPT-3: self-contained deterministic HTML with zero external URLs or SDK keys", async () => {
    const src = "export function x() { return flagsmith.getValue('checkout_v3') === 'B' ? 1 : 2; }\n";
    const repo = createTempRepo({ "src/x.ts": src });
    repos.push(repo);

    const sha = crypto.createHash("sha256").update(src).digest("hex");
    const after = "export function x() { return 1; }\n";
    const afterSha = crypto.createHash("sha256").update(after).digest("hex");
    const input = makeReadyInput({
      code: { ...makeReadyInput().code, commit: repo.head() },
    });
    const plan = buildPlan({
      readinessInput: input,
      report: evaluateReadiness(input),
      environment: "Production",
      files: [{ path: "src/x.ts", beforeSha256: sha, after, afterSha256: afterSha }],
      affectedTests: [],
      now: () => new Date("2026-11-28T12:00:00.000Z"),
    });

    const planPath = path.join(os.tmpdir(), `rpt-plan-${Date.now()}.json`);
    const htmlPath = path.join(os.tmpdir(), `rpt-out-${Date.now()}.html`);
    fs.writeFileSync(planPath, JSON.stringify(plan, null, 2));

    const res = await runCliCommand(
      ["plan", "report", planPath, "--html", htmlPath, "--json"],
      { flagsmith: new FakeFlagsmithCli(), repo: new GitRepo(repo.dir) },
    );
    expect(res.exitCode).toBe(0);
    const html = fs.readFileSync(htmlPath, "utf8");
    expect(html).not.toMatch(/https?:\/\/cdn|<script\b[^>]*src=/i);
    expect(html).not.toContain("Qc5m7bw7NjVmdzsNnNpaF5");
    expect(html).not.toContain("ConfXg6L4TVgv3Fgmnum2v");

    // Deterministic output for identical plan
    const html2 = renderPlanHtmlReport({
      plan,
      diffs: [{ path: "src/x.ts", before: src, after }],
    });
    expect(html).toBe(html2);

    fs.rmSync(planPath, { force: true });
    fs.rmSync(htmlPath, { force: true });
  });

  it("RPT-2: escapes hostile HTML/script payloads inside diffs and plan fields", () => {
    const input = makeReadyInput();
    const after = 'export const xss = "<script>alert(1)</script><img src=x onerror=alert(2)>";\n';
    const plan = buildPlan({
      readinessInput: input,
      report: evaluateReadiness(input),
      environment: "Production",
      files: [
        {
          path: "src/<evil>.ts",
          beforeSha256: "a".repeat(64),
          after,
          afterSha256: "b".repeat(64),
        },
      ],
      affectedTests: [],
      now: () => new Date("2026-11-28T12:00:00.000Z"),
    });

    const html = renderPlanHtmlReport({
      plan,
      diffs: [{ path: "src/<evil>.ts", before: "<script>before()</script>", after }],
    });
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img ");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  });

  it("RPT-4: refuses to render a tampered plan", async () => {
    const repo = createTempRepo({ "src/a.ts": "export const a = 1;\n" });
    repos.push(repo);
    const input = makeReadyInput();
    const plan = buildPlan({
      readinessInput: input,
      report: evaluateReadiness(input),
      environment: "Production",
      files: [],
      affectedTests: [],
      now: () => new Date("2026-11-28T12:00:00.000Z"),
    });
    const tampered = { ...plan, environment: "TamperedEnv" };

    expect(() => renderPlanHtmlReport({ plan: tampered })).toThrow(/PLAN_TAMPERED/);

    const badPath = path.join(os.tmpdir(), `rpt-tampered-${Date.now()}.json`);
    const htmlPath = path.join(os.tmpdir(), `rpt-tampered-${Date.now()}.html`);
    fs.writeFileSync(badPath, JSON.stringify(tampered));
    const cliRes = await runCliCommand(
      ["plan", "report", badPath, "--html", htmlPath, "--json"],
      { flagsmith: new FakeFlagsmithCli(), repo: new GitRepo(repo.dir) },
    );
    expect(cliRes.exitCode).toBe(14);
    expect(cliRes.error?.code).toBe("PLAN_TAMPERED");
    expect(fs.existsSync(htmlPath)).toBe(false);
    fs.rmSync(badPath, { force: true });
  });
});
