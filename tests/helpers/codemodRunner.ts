import vm from "node:vm";
import ts from "typescript";
import { expect } from "vitest";
import { applyCodemod } from "../../src/codemod.js";
import type { Winner } from "../../src/types.js";

export interface GoldenCodemodCase {
  name: string;
  file: string;
  flagKey: string;
  winner: Winner;
  input: string;
  expected: string;
  shouldChange: boolean;
  /** Exported function name (`run`) and argument vectors to verify CMD-9 semantic equivalence */
  entryExport?: string;
  argMatrix?: unknown[][];
}

export function assertValidSyntax(file: string, source: string): void {
  const isTsx = file.endsWith(".tsx") || file.endsWith(".jsx");
  const sf = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    isTsx ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  // TypeScript's internal parseDiagnostics exists at runtime on SourceFile
  const diags = (sf as unknown as { parseDiagnostics?: ts.Diagnostic[] }).parseDiagnostics ?? [];
  expect(diags, `Syntax diagnostics in ${file}`).toEqual([]);
}

function evaluateModule(
  file: string,
  source: string,
  flagKey: string,
  winner: Winner,
): Record<string, unknown> {
  const transpiled = ts.transpileModule(source, {
    fileName: file,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.React,
      esModuleInterop: true,
    },
  });

  const exportsObj: Record<string, unknown> = {};
  const moduleObj = { exports: exportsObj };

  const stubFlagsmith = {
    hasFeature: (k: string) =>
      k === flagKey && winner.kind === "boolean" ? winner.enabled : false,
    isFeatureEnabled: (k: string) =>
      k === flagKey && winner.kind === "boolean" ? winner.enabled : false,
    getValue: (k: string) =>
      k === flagKey && winner.kind === "variant" ? winner.value : null,
    getFeatureValue: (k: string) =>
      k === flagKey && winner.kind === "variant" ? winner.value : null,
    getExperimentFlag: (k: string) =>
      k !== flagKey
        ? { enabled: false, value: null, variant: null }
        : winner.kind === "boolean"
          ? { enabled: winner.enabled, value: null, variant: null }
          : { enabled: true, value: winner.value, variant: winner.key },
    useExperiment: (k: string) =>
      k !== flagKey
        ? { enabled: false, value: null, variant: null }
        : winner.kind === "boolean"
          ? { enabled: winner.enabled, value: null, variant: null }
          : { enabled: true, value: winner.value, variant: winner.key },
    trackExposureEvent: () => {},
    trackEvent: () => {},
  };

  const sandbox = {
    module: moduleObj,
    exports: exportsObj,
    flagsmith: stubFlagsmith,
    useExperiment: stubFlagsmith.useExperiment,
    trackExposureEvent: stubFlagsmith.trackExposureEvent,
    trackEvent: stubFlagsmith.trackEvent,
    React: {
      createElement: (type: unknown, props: unknown, ...children: unknown[]) => ({
        type,
        props,
        children,
      }),
    },
    require: () => Object.assign({ flagsmith: stubFlagsmith }, stubFlagsmith),
  };

  vm.runInNewContext(transpiled.outputText, sandbox, { filename: file });
  return moduleObj.exports;
}

export function runGoldenCodemodCase(c: GoldenCodemodCase): void {
  const first = applyCodemod({
    file: c.file,
    content: c.input,
    flagKey: c.flagKey,
    winner: c.winner,
  });

  expect(first.changed).toBe(c.shouldChange);
  expect(first.output).toBe(c.expected);
  assertValidSyntax(c.file, first.output);

  // CMD-8: idempotency
  const second = applyCodemod({
    file: c.file,
    content: first.output,
    flagKey: c.flagKey,
    winner: c.winner,
  });
  expect(second.changed).toBe(false);
  expect(second.output).toBe(first.output);

  // CMD-9: differential semantic equivalence in Node vm
  if (c.entryExport && c.argMatrix) {
    const origExports = evaluateModule(c.file, c.input, c.flagKey, c.winner);
    const nextExports = evaluateModule(c.file, first.output, c.flagKey, c.winner);
    const origFn = origExports[c.entryExport] as (...args: unknown[]) => unknown;
    const nextFn = nextExports[c.entryExport] as (...args: unknown[]) => unknown;
    expect(typeof origFn).toBe("function");
    expect(typeof nextFn).toBe("function");

    for (const args of c.argMatrix) {
      expect(nextFn(...args)).toEqual(origFn(...args));
    }
  }
}
