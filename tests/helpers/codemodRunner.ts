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

interface VmEvalResult {
  exportsObj: Record<string, unknown>;
  exposureCalls: Array<{ key: string; opts?: unknown }>;
  conversionCalls: Array<{ event: string; value?: unknown }>;
}

function evaluateModule(
  file: string,
  source: string,
  flagKey: string,
  winner: Winner,
): VmEvalResult {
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
  const exposureCalls: Array<{ key: string; opts?: unknown }> = [];
  const conversionCalls: Array<{ event: string; value?: unknown }> = [];

  const stubFlagsmith = {
    hasFeature: (k: string) =>
      k === flagKey && winner.kind === "boolean" ? winner.enabled : false,
    isFeatureEnabled: (k: string) =>
      k === flagKey && winner.kind === "boolean" ? winner.enabled : false,
    getValue: (k: string) =>
      k === flagKey && winner.kind === "variant" ? winner.value : null,
    getFeatureValue: (k: string) =>
      k === flagKey && winner.kind === "variant" ? winner.value : null,
    getExperimentFlag: (k: string) => {
      exposureCalls.push({ key: k });
      if (k !== flagKey) return { enabled: false, value: null, variant: null };
      return winner.kind === "boolean"
        ? { enabled: winner.enabled, value: null, variant: null }
        : { enabled: true, value: winner.value, variant: winner.key };
    },
    useExperiment: (k: string) => {
      exposureCalls.push({ key: k });
      if (k !== flagKey) return { enabled: false, value: null, variant: null };
      return winner.kind === "boolean"
        ? { enabled: winner.enabled, value: null, variant: null }
        : { enabled: true, value: winner.value, variant: winner.key };
    },
    trackExposureEvent: (k: string, opts?: unknown) => {
      exposureCalls.push({ key: k, ...(opts !== undefined ? { opts } : {}) });
    },
    trackEvent: (event: string, value?: unknown) => {
      conversionCalls.push({ event, ...(value !== undefined ? { value } : {}) });
    },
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
  return { exportsObj: moduleObj.exports, exposureCalls, conversionCalls };
}

export function verifyVmEquivalence(params: {
  file: string;
  before: string;
  after: string;
  flagKey: string;
  winner: Winner;
  entryExport: string;
  argMatrix: unknown[][];
}): void {
  const orig = evaluateModule(params.file, params.before, params.flagKey, params.winner);
  const next = evaluateModule(params.file, params.after, params.flagKey, params.winner);
  const origFn = orig.exportsObj[params.entryExport] as (...args: unknown[]) => unknown;
  const nextFn = next.exportsObj[params.entryExport] as (...args: unknown[]) => unknown;
  expect(typeof origFn).toBe("function");
  expect(typeof nextFn).toBe("function");

  for (const args of params.argMatrix) {
    orig.exposureCalls.length = 0;
    orig.conversionCalls.length = 0;
    next.exposureCalls.length = 0;
    next.conversionCalls.length = 0;

    const origOut = origFn(...args);
    const nextOut = nextFn(...args);
    expect(nextOut).toEqual(origOut);

    // Conversion analytics must remain 100% identical (CMD-16)
    expect(next.conversionCalls).toEqual(orig.conversionCalls);

    // Excluding removed exposures for the graduated flagKey, remaining exposure calls must match
    const origNonGraduatedExposures = orig.exposureCalls.filter(
      (e) => e.key !== params.flagKey,
    );
    expect(next.exposureCalls).toEqual(origNonGraduatedExposures);
  }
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
    verifyVmEquivalence({
      file: c.file,
      before: c.input,
      after: first.output,
      flagKey: c.flagKey,
      winner: c.winner,
      entryExport: c.entryExport,
      argMatrix: c.argMatrix,
    });
  }
}
