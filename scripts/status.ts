import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

interface SpecReq {
  id: string;
  priority: "P0" | "P1";
  title: string;
}

type StatusLabel = "PASS" | "FAIL" | "BACKLOG";

const ROOT = process.cwd();
const SPEC_PATH = path.join(ROOT, "spec.md");

function parseSpecRequirements(): SpecReq[] {
  const spec = fs.readFileSync(SPEC_PATH, "utf8");
  const reqs: SpecReq[] = [];
  for (const line of spec.split(/\r?\n/)) {
    const m = line.match(/^\s*-\s+\*\*([A-Z][A-Z0-9]{2}-\d+)\*\*\s+\[(P0|P1)\]\s+(.+)$/);
    if (m?.[1] && m[2] && m[3]) {
      reqs.push({ id: m[1], priority: m[2] as "P0" | "P1", title: m[3].trim() });
    }
  }
  return reqs;
}

interface VitestAssertionResult {
  title: string;
  fullName: string;
  status: "passed" | "failed" | "pending" | "todo" | "skipped";
}

interface VitestJsonReport {
  testResults?: Array<{
    assertionResults?: VitestAssertionResult[];
  }>;
}

function runVitestJson(configFile: string): VitestAssertionResult[] {
  const res = spawnSync(
    "npx",
    ["vitest", "run", "--config", configFile, "--reporter=json"],
    { cwd: ROOT, encoding: "utf8", maxBuffer: 20 * 1024 * 1024 },
  );
  const raw = res.stdout?.trim() ?? "";
  const jsonStart = raw.indexOf("{");
  if (jsonStart === -1) return [];
  try {
    const parsed = JSON.parse(raw.slice(jsonStart)) as VitestJsonReport;
    return (parsed.testResults ?? []).flatMap((tr) => tr.assertionResults ?? []);
  } catch {
    return [];
  }
}

function main(): void {
  const includeE2E = process.argv.includes("--e2e") || process.env.FLAGGRAD_STATUS_E2E === "1";
  const strict = process.argv.includes("--strict");
  const reqs = parseSpecRequirements();

  const assertions = [
    ...runVitestJson("vitest.config.ts"),
    ...(includeE2E ? runVitestJson("vitest.e2e.config.ts") : []),
  ];

  const byReq = new Map<string, VitestAssertionResult[]>();
  for (const a of assertions) {
    for (const m of a.title.matchAll(/\b([A-Z][A-Z0-9]{2}-\d+)\b/g)) {
      if (!m[1]) continue;
      const list = byReq.get(m[1]) ?? [];
      list.push(a);
      byReq.set(m[1], list);
    }
  }

  const counts: Record<StatusLabel, number> = { PASS: 0, FAIL: 0, BACKLOG: 0 };
  let p0Failures = 0;

  for (const req of reqs) {
    const matches = byReq.get(req.id) ?? [];
    let status: StatusLabel = "BACKLOG";
    if (matches.length > 0) {
      const hasFail = matches.some((m) => m.status === "failed");
      const allTodoOrPending = matches.every(
        (m) => m.status === "todo" || m.status === "pending" || m.status === "skipped",
      );
      if (hasFail) status = "FAIL";
      else if (allTodoOrPending) status = "BACKLOG";
      else status = "PASS";
    }
    counts[status]++;
    if (req.priority === "P0" && status !== "PASS") {
      p0Failures++;
    }
    console.log(
      `${status.padEnd(7)} [${req.priority}] ${req.id.padEnd(7)} ${req.title.slice(0, 72)}`,
    );
  }

  console.log(
    `\nSummary: ${reqs.length} requirements | PASS=${counts.PASS} FAIL=${counts.FAIL} BACKLOG=${counts.BACKLOG}` +
      (includeE2E ? " (with E2E)" : " (unit/integration only; pass --e2e to include E2E-*)"),
  );

  if (strict && p0Failures > 0) {
    process.exitCode = 1;
  }
}

main();
