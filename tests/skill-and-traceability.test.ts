import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseCliArgs } from "../src/cliSpec.js";

const ROOT = process.cwd();
const SKILL_PATH = path.join(ROOT, "skills/flaggrad-graduate/SKILL.md");

function parseSkill() {
  const raw = fs.readFileSync(SKILL_PATH, "utf8");
  const fmMatch = raw.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  const frontmatter = fmMatch?.[1] ?? "";
  const body = fmMatch?.[2] ?? "";
  const codeBlocks = [...body.matchAll(/```(?:bash|sh)?\n([\s\S]*?)```/g)].map(
    (m) => m[1] ?? "",
  );
  const flaggradLines = codeBlocks
    .flatMap((b) => b.split(/\r?\n/))
    .map((l) => l.trim())
    .filter((l) => l.startsWith("flaggrad "));
  return { raw, frontmatter, body, codeBlocks, flaggradLines };
}

function collectTestIds(dir: string): Set<string> {
  const ids = new Set<string>();
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      for (const id of collectTestIds(full)) ids.add(id);
    } else if (entry.name.endsWith(".ts")) {
      const content = fs.readFileSync(full, "utf8");
      for (const m of content.matchAll(/\b([A-Z][A-Z0-9]{2}-\d+)\b/g)) {
        if (m[1]) ids.add(m[1]);
      }
    }
  }
  return ids;
}

describe("Agent Skill & Spec Traceability (SKL-*, TRC-1)", () => {
  it("SKL-1: frontmatter name matches directory (kebab-case) and description is 1..1024 chars", () => {
    const { frontmatter } = parseSkill();
    const nameMatch = frontmatter.match(/^name:\s*(.+)$/m);
    const descMatch = frontmatter.match(/^description:\s*(.+)$/m);

    const name = nameMatch?.[1]?.trim() ?? "";
    const desc = descMatch?.[1]?.trim() ?? "";
    expect(name).toBe("flaggrad-graduate");
    expect(name).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    expect(desc.length).toBeGreaterThanOrEqual(1);
    expect(desc.length).toBeLessThanOrEqual(1024);
  });

  it("SKL-2: every flaggrad command in skill code blocks parses against cliSpec", () => {
    const { flaggradLines } = parseSkill();
    expect(flaggradLines.length).toBeGreaterThan(0);

    for (const line of flaggradLines) {
      const args = line.replace(/^flaggrad\s+/, "").split(/\s+/);
      expect(() => parseCliArgs(args), `Failed to parse: ${line}`).not.toThrow();
    }
  });

  it("SKL-3: two named checkpoints exist, plan apply only after Checkpoint 1 and --confirm-deployed only after Checkpoint 2", () => {
    const { body } = parseSkill();
    const cp1 = body.indexOf("Checkpoint 1");
    const cp2 = body.indexOf("Checkpoint 2");
    const applyIdx = body.indexOf("plan apply");
    const confirmIdx = body.indexOf("--confirm-deployed");

    expect(cp1).toBeGreaterThan(-1);
    expect(cp2).toBeGreaterThan(cp1);
    expect(applyIdx).toBeGreaterThan(cp1);
    expect(applyIdx).toBeLessThan(cp2);
    expect(confirmIdx).toBeGreaterThan(cp2);
  });

  it("SKL-4: skill is compact (<= 300 lines and <= 2500 estimated tokens)", () => {
    const { raw } = parseSkill();
    const lines = raw.split(/\r?\n/).length;
    const estTokens = Math.ceil(raw.length / 4);
    expect(lines).toBeLessThanOrEqual(300);
    expect(estTokens).toBeLessThanOrEqual(2500);
  });

  it("SKL-5: no code block invokes `flagsmith feature update` directly", () => {
    const { codeBlocks } = parseSkill();
    for (const block of codeBlocks) {
      expect(block).not.toMatch(/\bflagsmith\s+feature\s+update\b/);
    }
  });

  it("SKL-6: every flaggrad command in the skill passes --json", () => {
    const { flaggradLines } = parseSkill();
    expect(flaggradLines.length).toBeGreaterThan(0);
    for (const line of flaggradLines) {
      expect(line, `Missing --json: ${line}`).toContain("--json");
    }
  });

  it("SKL-7: first command in workflow is flaggrad doctor --json and states fail stops the job", () => {
    const { flaggradLines, body } = parseSkill();
    expect(flaggradLines[0]).toMatch(/^flaggrad\s+doctor\b.*--json/);
    expect(body.toLowerCase()).toContain("stop");
  });

  it("TRC-1: every requirement ID in spec.md has at least one mapped test", () => {
    const spec = fs.readFileSync(path.join(ROOT, "spec.md"), "utf8");
    const specIds = new Set<string>();
    for (const m of spec.matchAll(/^\s*-\s+\*\*([A-Z][A-Z0-9]{2}-\d+)\*\*/gm)) {
      if (m[1]) specIds.add(m[1]);
    }
    expect(specIds.size).toBeGreaterThan(50);

    const testedIds = collectTestIds(path.join(ROOT, "tests"));
    const missing = [...specIds].filter((id) => !testedIds.has(id));
    expect(missing, `Requirements missing tests: ${missing.join(", ")}`).toEqual([]);
  });
});
