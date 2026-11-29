import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();

describe("Release Hygiene & Consistency (REL-*)", () => {
  it("REL-1: verify:quickstart and bench scripts exist cleanly in package.json and scripts/", () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")) as {
      scripts?: Record<string, string>;
    };
    expect(pkg.scripts?.["verify:quickstart"]).toBe("node scripts/verify-quickstart.mjs");
    expect(fs.existsSync(path.join(ROOT, "scripts/verify-quickstart.mjs"))).toBe(true);
    expect(pkg.scripts?.["bench"]).toBe("node scripts/run-benchmark.mjs");
    expect(fs.existsSync(path.join(ROOT, "scripts/run-benchmark.mjs"))).toBe(true);
  });

  it("REL-2: required community & security repository files exist", () => {
    for (const file of ["LICENSE", "README.md", "CONTRIBUTING.md", "SECURITY.md"]) {
      expect(fs.existsSync(path.join(ROOT, file)), `Missing ${file}`).toBe(true);
    }
    expect(fs.readFileSync(path.join(ROOT, "LICENSE"), "utf8")).toContain("MIT");
  });

  it("REL-3: docker-compose.yml pins Flagsmith to tested 2.295.x image and README includes Tested Versions table", () => {
    const compose = fs.readFileSync(path.join(ROOT, "docker-compose.yml"), "utf8");
    expect(compose).toMatch(/flagsmith\/flagsmith:v?2\.295\.\d+/);
    const readme = fs.readFileSync(path.join(ROOT, "README.md"), "utf8");
    expect(readme).toContain("2.295.2");
    expect(readme).toContain("2.0.0");
  });

  it("REL-4: GitHub Actions CI workflow runs typecheck and unit/integration suites on push and pull_request", () => {
    const ciPath = path.join(ROOT, ".github/workflows/ci.yml");
    expect(fs.existsSync(ciPath)).toBe(true);
    const ci = fs.readFileSync(ciPath, "utf8");
    expect(ci).toContain("push");
    expect(ci).toContain("pull_request");
    expect(ci).toContain("npm run typecheck");
    expect(ci).toContain("npm test");
  });

  it("REL-5: README accurately lists supported AST patterns without claiming unsupported forms", () => {
    const readme = fs.readFileSync(path.join(ROOT, "README.md"), "utf8");
    expect(readme).toContain("boolean_if");
    expect(readme).toContain("boolean_ternary");
    expect(readme).toContain("variant_ternary");
    // Ensure Supported Patterns column never falsely claims unsupported forms in the "Handled" cell
    const handledRow = (pat: string) => {
      const m = readme.match(new RegExp(`\\|\\s*\`${pat}\`\\s*\\|([^|]+)\\|`));
      return m?.[1] ?? "";
    };
    expect(handledRow("boolean_if")).not.toMatch(/getBoolean|\.enabled|negated forms/i);
    expect(handledRow("variant_ternary")).not.toMatch(/loose equality|strict\/loose/i);
  });
});
