import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();

const PURE_CORE_FILES = [
  "src/readiness.ts",
  "src/scanner.ts",
  "src/codemod.ts",
  "src/plan.ts",
  "src/archive.ts",
  "src/cli.ts",
  "src/cliSpec.ts",
];

function walkTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkTsFiles(full));
    else if (entry.name.endsWith(".ts")) out.push(full);
  }
  return out;
}

function walkJsonFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkJsonFiles(full));
    else if (entry.name.endsWith(".json")) out.push(full);
  }
  return out;
}

describe("Static Architecture, Security & Fixture Guardrails", () => {
  it("ADP-7: pure core modules import no adapter, fs, child_process, or network module", () => {
    const forbidden = [
      /from\s+["'](?:node:)?fs(?:\/promises)?["']/,
      /from\s+["'](?:node:)?child_process["']/,
      /from\s+["'](?:node:)?https?["']/,
      /from\s+["']\.\/flagsmith\//,
      /from\s+["']\.\/repo(?:\.js)?["']/,
    ];

    for (const rel of PURE_CORE_FILES) {
      const content = fs.readFileSync(path.join(ROOT, rel), "utf8");
      for (const re of forbidden) {
        expect(content, `${rel} matched forbidden import ${re}`).not.toMatch(re);
      }
    }
  });

  it("SEC-4: no shell execution, shell: true, or eval/new Function in src/; child_process restricted to runner/repo", () => {
    const srcFiles = walkTsFiles(path.join(ROOT, "src"));
    for (const full of srcFiles) {
      const rel = path.relative(ROOT, full).replace(/\\/g, "/");
      const content = fs.readFileSync(full, "utf8");
      expect(content, `${rel} uses exec(`).not.toMatch(/\bexec(?:Sync)?\s*\(/);
      expect(content, `${rel} sets shell: true`).not.toMatch(/shell\s*:\s*true/);
      expect(content, `${rel} uses eval(`).not.toMatch(/\beval\s*\(/);
      expect(content, `${rel} uses new Function`).not.toMatch(/\bnew\s+Function\b/);

      if (rel !== "src/flagsmith/runner.ts" && rel !== "src/repo.ts") {
        expect(content, `${rel} imports child_process`).not.toMatch(/child_process/);
      }
    }
  });

  it("FIX-1: every Flagsmith fixture declares _meta.provenance as 'assumed' or 'captured'", () => {
    const files = walkJsonFiles(path.join(ROOT, "tests/fixtures"));
    expect(files.length).toBeGreaterThan(0);

    for (const full of files) {
      const rel = path.relative(ROOT, full).replace(/\\/g, "/");
      const parsed = JSON.parse(fs.readFileSync(full, "utf8")) as {
        _meta?: { provenance?: string };
      };
      expect(
        parsed._meta?.provenance,
        `${rel} missing _meta.provenance`,
      ).toMatch(/^(assumed|captured)$/);
    }
  });

  it("FIX-2: when FLAGGRAD_REQUIRE_CAPTURED=1, no Flagsmith fixture may be 'assumed'", () => {
    const files = walkJsonFiles(path.join(ROOT, "tests/fixtures"));
    const requireCaptured = process.env.FLAGGRAD_REQUIRE_CAPTURED === "1";

    for (const full of files) {
      const parsed = JSON.parse(fs.readFileSync(full, "utf8")) as {
        _meta?: { provenance?: string };
      };
      if (requireCaptured) {
        expect(parsed._meta?.provenance).toBe("captured");
      } else {
        expect(["assumed", "captured"]).toContain(parsed._meta?.provenance);
      }
    }
  });
});
