import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { applyCodemod } from "../src/codemod.js";
import { scanSources } from "../src/scanner.js";
import { GOLDEN_CODEMOD_CASES } from "./fixtures/codemod/cases.js";
import {
  assertValidSyntax,
  runGoldenCodemodCase,
  verifyVmEquivalence,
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

  it("SCN-18 & CMD-16 fail-closed: early-return experiment guard with nested trackExposureEvent leaves code unchanged and emits uncertain", () => {
    const input = [
      "export function run(msg: string) {",
      "  const flag = flagsmith.getExperimentFlag('promo_exp');",
      "  if (flag?.enabled) {",
      "    flagsmith.trackExposureEvent('promo_exp');",
      "    return `exp:${msg}`;",
      "  }",
      "  return msg;",
      "}",
    ].join("\n");

    const scan = scanSources(
      [{ path: "src/early.ts", content: input }],
      { flagKey: "promo_exp" },
    );
    expect(scan.supportedRefs).toEqual([]);
    expect(scan.uncertainRefs.map((u) => u.reason)).toContain("early_return_form");

    const res = applyCodemod({
      file: "src/early.ts",
      content: input,
      flagKey: "promo_exp",
      winner: { kind: "boolean", enabled: true },
    });
    expect(res.changed).toBe(false);
    expect(res.output).toBe(input);
  });

  it("CMD-8 & CMD-9 properties: generated Experiment SDK programs preserve semantics, conversions, and idempotency", () => {
    fc.assert(
      fc.property(
        fc.record({
          useHook: fc.boolean(),
          propField: fc.constantFrom("value", "variant"),
          op: fc.constantFrom("===", "!=="),
          winnerIsB: fc.boolean(),
          includeExposure: fc.boolean(),
          includeConversion: fc.boolean(),
          includeSibling: fc.boolean(),
          crlf: fc.boolean(),
        }),
        (cfg) => {
          const winner = cfg.winnerIsB
            ? ({ kind: "variant", key: "variant_b", value: "B" } as const)
            : ({ kind: "variant", key: "control", value: "control" } as const);
          const lit = cfg.propField === "variant" ? "variant_b" : "B";
          const eol = cfg.crlf ? "\r\n" : "\n";

          const lines: string[] = ["export function run(x: number) {"];
          lines.push(
            cfg.useHook
              ? "  const flag = useExperiment('exp_prop');"
              : "  const flag = flagsmith.getExperimentFlag('exp_prop');",
          );
          if (cfg.includeExposure) {
            lines.push("  flagsmith.trackExposureEvent('exp_prop', { value: flag?.value });");
          }
          if (cfg.includeSibling) {
            lines.push("  flagsmith.trackExposureEvent('sibling_exp');");
          }
          lines.push(`  const branch = flag?.${cfg.propField} ${cfg.op} '${lit}' ? x + 10 : x - 1;`);
          if (cfg.includeConversion) {
            lines.push("  flagsmith.trackEvent('purchase_completed', x);");
          }
          lines.push("  return `${branch}:${x}`;");
          lines.push("}");
          const src = lines.join(eol);

          const first = applyCodemod({
            file: "src/prop.ts",
            content: src,
            flagKey: "exp_prop",
            winner,
            variantValues: ["control", "B"],
            variantKeys: ["control", "variant_b"],
          });
          expect(first.changed).toBe(true);
          assertValidSyntax("src/prop.ts", first.output);
          expect(first.output).not.toContain("exp_prop");

          // Idempotency
          const second = applyCodemod({
            file: "src/prop.ts",
            content: first.output,
            flagKey: "exp_prop",
            winner,
            variantValues: ["control", "B"],
            variantKeys: ["control", "variant_b"],
          });
          expect(second.changed).toBe(false);
          expect(second.output).toBe(first.output);

          // Differential VM check (return values, identical trackEvent calls, only graduated exposures removed)
          verifyVmEquivalence({
            file: "src/prop.ts",
            before: src,
            after: first.output,
            flagKey: "exp_prop",
            winner,
            entryExport: "run",
            argMatrix: [[1], [42]],
          });
        },
      ),
      { numRuns: 40 },
    );
  });
});
