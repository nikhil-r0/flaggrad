import { describe, expect, it } from "vitest";
import { applyCodemod } from "../src/codemod.js";
import { GOLDEN_CODEMOD_CASES } from "./fixtures/codemod/cases.js";
import {
  assertValidSyntax,
  runGoldenCodemodCase,
} from "./helpers/codemodRunner.js";

describe("Codemod (CMD-*)", () => {
  for (const c of GOLDEN_CODEMOD_CASES) {
    it(c.entryExport ? `CMD-9 ${c.name}` : c.name, () => {
      runGoldenCodemodCase(c);
    });
  }

  it("CMD-4: winner/pattern kind mismatch leaves code unchanged and records winner_kind_mismatch", () => {
    const input = "export const v = flagsmith.getValue('f') === 'B' ? 1 : 2;";
    const res = applyCodemod({
      file: "src/mismatch.ts",
      content: input,
      flagKey: "f",
      winner: { kind: "boolean", enabled: true },
    });
    expect(res.changed).toBe(false);
    expect(res.output).toBe(input);
    expect(res.skipped.map((s) => s.reason)).toContain("winner_kind_mismatch");
  });

  it("CMD-4 & CMD-15: preserves getExperimentFlag const binding when branch is skipped due to winner_kind_mismatch", () => {
    const input = [
      "export function run() {",
      "  const flag = flagsmith.getExperimentFlag('f');",
      "  return flag?.value === 'B' ? 1 : 2;",
      "}",
    ].join("\n");
    const res = applyCodemod({
      file: "src/mismatch-binding.ts",
      content: input,
      flagKey: "f",
      winner: { kind: "boolean", enabled: true },
    });
    expect(res.changed).toBe(false);
    expect(res.output).toBe(input);
    expect(res.skipped.map((s) => s.reason)).toContain("winner_kind_mismatch");
  });

  it("CMD-7 & CMD-8: output always parses and is idempotent across boolean and variant winners", () => {
    const samples = [
      {
        file: "src/p1.ts",
        flagKey: "k",
        winner: { kind: "boolean", enabled: true } as const,
        content: "if (flagsmith.hasFeature('k')) {\n  const x = 1;\n  use(x);\n}\n",
      },
      {
        file: "src/p2.ts",
        flagKey: "k",
        winner: { kind: "variant", key: "control", value: "control" } as const,
        content: "export const a = flagsmith.getValue('k') === 'B' ? 10 : 20;\n",
      },
    ];

    for (const s of samples) {
      const first = applyCodemod(s);
      assertValidSyntax(s.file, first.output);
      const second = applyCodemod({ ...s, content: first.output });
      expect(second.changed).toBe(false);
      expect(second.output).toBe(first.output);
    }
  });
});
