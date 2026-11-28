import { describe, expect, it } from "vitest";
import { scanSources } from "../src/scanner.js";

describe("AST Scanner (SCN-*)", () => {
  it("SCN-1: boolean reads in if and ternary conditions report file and 1-based line", () => {
    const res = scanSources(
      [
        {
          path: "src/app.ts",
          content: [
            "export function f() {",
            "  if (flagsmith.hasFeature('new_checkout')) { log(); }",
            "  return client.isFeatureEnabled('new_checkout') ? 1 : 2;",
            "}",
          ].join("\n"),
        },
      ],
      { flagKey: "new_checkout" },
    );

    expect(res.supportedRefs.map((r) => [r.kind, r.line])).toEqual([
      ["boolean_if", 2],
      ["boolean_ternary", 3],
    ]);
  });

  it("SCN-2: variant equality ternaries (=== and !==) record compared literal and operator", () => {
    const res = scanSources(
      [
        {
          path: "src/v.tsx",
          content: [
            "const a = flagsmith.getValue('checkout_v3') === 'B' ? 1 : 2;",
            "const b = flagsmith.getFeatureValue('checkout_v3') !== 'control' ? 3 : 4;",
          ].join("\n"),
        },
      ],
      { flagKey: "checkout_v3" },
    );

    expect(res.supportedRefs).toHaveLength(2);
    expect(res.supportedRefs[0]).toMatchObject({
      kind: "variant_ternary",
      comparedLiteral: "B",
      operator: "===",
      line: 1,
    });
    expect(res.supportedRefs[1]).toMatchObject({
      kind: "variant_ternary",
      comparedLiteral: "control",
      operator: "!==",
      line: 2,
    });
  });

  it("SCN-3: keys match exactly — prefix/suffix keys do not match", () => {
    const res = scanSources(
      [
        {
          path: "src/keys.ts",
          content: [
            "flagsmith.hasFeature('new_checkout_v2');",
            "flagsmith.hasFeature('old_new_checkout');",
            "flagsmith.hasFeature('new_checkout');",
          ].join("\n"),
        },
      ],
      { flagKey: "new_checkout" },
    );

    expect(res.uncertainRefs.map((r) => r.line)).toEqual([3]);
  });

  it("SCN-4: dynamic-key calls split into repo-wide unresolved_dynamic_flag_access vs flag-specific dynamic_key", () => {
    const res = scanSources(
      [
        {
          path: "src/dyn.ts",
          content: [
            "const k = getFlagName();",
            "flagsmith.hasFeature(k);",
          ].join("\n"),
        },
      ],
      { flagKey: "checkout_v3" },
    );

    expect(res.uncertainRefs).toEqual([]);
    expect(res.repoDynamicFindings).toHaveLength(1);
    expect(res.repoDynamicFindings[0]).toMatchObject({
      scope: "repository",
      reason: "unresolved_dynamic_flag_access",
      file: "src/dyn.ts",
      line: 2,
    });
  });

  it("SCN-5: negated, compound, bare-value, and early-return shapes are uncertain with specific reasons", () => {
    const res = scanSources(
      [
        {
          path: "src/shapes.ts",
          content: [
            "if (!flagsmith.hasFeature('f')) {}",
            "if (flagsmith.hasFeature('f') && ready) {}",
            "const on = flagsmith.hasFeature('f');",
            "function g() { if (flagsmith.hasFeature('f')) { return 1; } return 2; }",
          ].join("\n"),
        },
      ],
      { flagKey: "f" },
    );

    expect(res.supportedRefs).toEqual([]);
    expect(res.uncertainRefs.map((r) => r.reason)).toEqual([
      "negated_condition",
      "compound_condition",
      "unsupported_condition_shape",
      "early_return_form",
    ]);
  });

  it("SCN-6: useFlags([...]) containing key is uncertain react_hook", () => {
    const res = scanSources(
      [
        {
          path: "src/Hook.tsx",
          content: "const flags = useFlags(['checkout_v3', 'other']);",
        },
      ],
      { flagKey: "checkout_v3" },
    );
    expect(res.uncertainRefs.map((r) => r.reason)).toEqual(["react_hook"]);
  });

  it("SCN-7: other string literals equal to key are uncertain unclassified_literal", () => {
    const res = scanSources(
      [
        {
          path: "src/config.ts",
          content: "export const FLAGS = { checkout: 'checkout_v3' };",
        },
      ],
      { flagKey: "checkout_v3" },
    );
    expect(res.uncertainRefs.map((r) => r.reason)).toEqual([
      "unclassified_literal",
    ]);
  });

  it("SCN-8: references in test files are reported separately in testRefs", () => {
    const res = scanSources(
      [
        { path: "tests/a.test.ts", content: "if (flagsmith.hasFeature('k')) { a(); }" },
        { path: "src/__tests__/b.ts", content: "if (flagsmith.hasFeature('k')) { b(); }" },
        { path: "src/c.spec.tsx", content: "if (flagsmith.hasFeature('k')) { c(); }" },
      ],
      { flagKey: "k" },
    );
    expect(res.supportedRefs).toEqual([]);
    expect(res.uncertainRefs).toEqual([]);
    expect(res.testRefs).toHaveLength(3);
  });

  it("SCN-9: node_modules, dist, build, coverage, .git are ignored and non-JS/TS files produce no AST refs", () => {
    const res = scanSources(
      [
        { path: "node_modules/pkg/index.js", content: "flagsmith.hasFeature('k')" },
        { path: "dist/app.js", content: "flagsmith.hasFeature('k')" },
        { path: "build/app.js", content: "flagsmith.hasFeature('k')" },
        { path: "coverage/index.js", content: "flagsmith.hasFeature('k')" },
        { path: ".git/hooks/pre-commit.js", content: "flagsmith.hasFeature('k')" },
        { path: "README.md", content: "Use flagsmith.hasFeature('k') here." },
      ],
      { flagKey: "k" },
    );
    expect(res.supportedRefs).toEqual([]);
    expect(res.uncertainRefs).toEqual([]);
    expect(res.textMentions.map((m) => m.file)).toEqual(["README.md"]);
  });

  it("SCN-10: comments and non-source text files produce textMentions only", () => {
    const res = scanSources(
      [
        { path: "src/a.ts", content: "// TODO remove checkout_v3\nconst x = 1;" },
        { path: "docs/notes.txt", content: "checkout_v3 notes" },
      ],
      { flagKey: "checkout_v3" },
    );
    expect(res.supportedRefs).toEqual([]);
    expect(res.uncertainRefs).toEqual([]);
    expect(res.textMentions).toEqual([
      { file: "src/a.ts", line: 1, kind: "comment" },
      { file: "docs/notes.txt", line: 1, kind: "non_source" },
    ]);
  });

  it("SCN-11: line numbers are exact for CRLF files and non-ASCII content", () => {
    const res = scanSources(
      [
        {
          path: "src/unicode.ts",
          content: "// 🚀 café résumé\r\nconst greeting = 'こんにちは';\r\nif (flagsmith.hasFeature('k')) { go(); }\r\n",
        },
      ],
      { flagKey: "k" },
    );
    expect(res.supportedRefs[0]?.line).toBe(3);
  });

  it("SCN-12: file containing key with syntax errors reports unparseable_file", () => {
    const res = scanSources(
      [
        {
          path: "src/broken.ts",
          content: "const broken = ; if (flagsmith.hasFeature('k')) {",
        },
      ],
      { flagKey: "k" },
    );
    expect(res.uncertainRefs).toHaveLength(1);
    expect(res.uncertainRefs[0]?.reason).toBe("unparseable_file");
  });

  it.todo("SCN-13 [P1]: same-file const string binding resolves to supported reference");
  it.todo("SCN-14 [P1]: early-return guard transforms into supported reference");
});
