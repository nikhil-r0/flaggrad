import ts from "typescript";
import { scanSources } from "./scanner.js";
import type {
  CodemodEdit,
  CodemodResult,
  CodemodSkipped,
  SupportedReference,
  Winner,
} from "./types.js";

export interface CodemodInput {
  file: string;
  content: string;
  flagKey: string;
  winner: Winner;
  variantValues?: Array<string | number | boolean>;
  variantKeys?: string[];
  methods?: {
    boolean?: string[];
    value?: string[];
    experiment?: string[];
    exposure?: string[];
    conversion?: string[];
  };
  receivers?: string[];
}

interface TextEdit {
  start: number;
  end: number;
  replacement: string;
  meta: CodemodEdit;
}

function getScriptKind(filePath: string): ts.ScriptKind {
  const lower = filePath.toLowerCase();
  if (lower.endsWith(".tsx")) return ts.ScriptKind.TSX;
  if (lower.endsWith(".jsx")) return ts.ScriptKind.JSX;
  if (lower.endsWith(".js") || lower.endsWith(".mjs") || lower.endsWith(".cjs")) {
    return ts.ScriptKind.JS;
  }
  return ts.ScriptKind.TS;
}

function getLeadingIndent(content: string, pos: number): string {
  const lineStart = content.lastIndexOf("\n", Math.max(0, pos - 1)) + 1;
  const prefix = content.slice(lineStart, pos);
  return /^[ \t]*$/.test(prefix) ? prefix : "";
}

function computeFullLineRemovalRange(
  content: string,
  start: number,
  end: number,
): { start: number; end: number } {
  const lineStart = content.lastIndexOf("\n", Math.max(0, start - 1)) + 1;
  const hasOnlyWsBefore = /^[ \t]*$/.test(content.slice(lineStart, start));
  if (!hasOnlyWsBefore) {
    return { start, end };
  }
  let removeEnd = end;
  if (content.slice(end, end + 2) === "\r\n") removeEnd = end + 2;
  else if (content[end] === "\n") removeEnd = end + 1;
  return { start: lineStart, end: removeEnd };
}

function hasLexicalDeclarations(block: ts.Block): boolean {
  for (const stmt of block.statements) {
    if (ts.isClassDeclaration(stmt) || ts.isFunctionDeclaration(stmt)) {
      return true;
    }
    if (ts.isVariableStatement(stmt)) {
      const flags = stmt.declarationList.flags;
      if ((flags & ts.NodeFlags.Let) !== 0 || (flags & ts.NodeFlags.Const) !== 0) {
        return true;
      }
    }
  }
  return false;
}

function reindentBlockBody(rawInner: string, targetIndent: string, eol: string): string {
  const inner = rawInner.replace(/^\r?\n/, "").replace(/\r?\n[ \t]*$/, "");
  if (!inner.trim()) return "";

  const lines = inner.split(/\r?\n/);
  let minIndent = Infinity;
  for (const line of lines) {
    if (line.trim().length === 0) continue;
    const match = line.match(/^[ \t]*/);
    const len = match ? match[0].length : 0;
    if (len < minIndent) minIndent = len;
  }
  if (!Number.isFinite(minIndent)) minIndent = 0;

  return lines
    .map((line, idx) => {
      if (line.trim().length === 0) return "";
      const stripped = line.slice(minIndent);
      // First line starts right at `ifStmt.getStart()`, after the existing line indent
      return idx === 0 ? stripped : `${targetIndent}${stripped}`;
    })
    .join(eol);
}

function formatKeptStatement(
  stmt: ts.Statement,
  content: string,
  sf: ts.SourceFile,
  targetIndent: string,
  eol: string,
): string {
  if (ts.isBlock(stmt)) {
    if (hasLexicalDeclarations(stmt)) {
      return content.slice(stmt.getStart(sf), stmt.getEnd());
    }
    const inner = content.slice(stmt.getStart(sf) + 1, stmt.getEnd() - 1);
    return reindentBlockBody(inner, targetIndent, eol);
  }
  return content.slice(stmt.getStart(sf), stmt.getEnd());
}

function isJsxNode(node: ts.Node): boolean {
  let cur = node;
  while (ts.isParenthesizedExpression(cur)) cur = cur.expression;
  return (
    ts.isJsxElement(cur) ||
    ts.isJsxSelfClosingElement(cur) ||
    ts.isJsxFragment(cur)
  );
}

function runSingleCodemodPass(
  input: CodemodInput,
  content: string,
): {
  output: string;
  changed: boolean;
  applied: CodemodEdit[];
  skipped: CodemodSkipped[];
  deferredNested: boolean;
} {
  const { file, flagKey, winner } = input;
  const eol = content.includes("\r\n") ? "\r\n" : "\n";

  const scan = scanSources([{ path: file, content }], {
    flagKey,
    ...(input.variantValues ? { variantValues: input.variantValues } : {}),
    ...(input.variantKeys ? { variantKeys: input.variantKeys } : {}),
    ...(input.methods ? { methods: input.methods } : {}),
    ...(input.receivers ? { receivers: input.receivers } : {}),
  });

  const allSupported: SupportedReference[] = [
    ...scan.supportedRefs,
    ...scan.testRefs.filter((r): r is SupportedReference => "kind" in r),
  ];

  if (allSupported.length === 0) {
    const skipped: CodemodSkipped[] = scan.uncertainRefs.map((u) => ({
      kind: u.reason,
      line: u.line,
      reason: u.reason,
    }));
    return {
      output: content,
      changed: false,
      applied: [],
      skipped,
      deferredNested: false,
    };
  }

  const sf = ts.createSourceFile(
    file,
    content,
    ts.ScriptTarget.Latest,
    true,
    getScriptKind(file),
  );

  const nodeBySpan = new Map<string, ts.Node>();
  const indexNodes = (node: ts.Node): void => {
    nodeBySpan.set(`${node.getStart(sf)}:${node.getEnd()}`, node);
    ts.forEachChild(node, indexNodes);
  };
  indexNodes(sf);

  const candidateEdits: Array<TextEdit & { bindingId?: string; refKind: SupportedReference["kind"] }> = [];
  const skipped: CodemodSkipped[] = [];
  const skippedBindings = new Set<string>();

  for (const ref of allSupported) {
    if (ref.kind === "experiment_binding") continue;
    const node = nodeBySpan.get(`${ref.start}:${ref.end}`);
    if (!node) continue;

    if (ref.kind === "exposure_tracking" && ts.isExpressionStatement(node)) {
      const range = computeFullLineRemovalRange(content, node.getStart(sf), node.getEnd());
      candidateEdits.push({
        start: range.start,
        end: range.end,
        replacement: "",
        meta: { kind: ref.kind, line: ref.line, start: range.start, end: range.end },
        refKind: ref.kind,
      });
    } else if (ref.kind === "boolean_if" && ts.isIfStatement(node)) {
      if (winner.kind !== "boolean") {
        skipped.push({ kind: ref.kind, line: ref.line, reason: "winner_kind_mismatch" });
        if (ref.bindingId) skippedBindings.add(ref.bindingId);
        continue;
      }

      const start = node.getStart(sf);
      const end = node.getEnd();
      const indent = getLeadingIndent(content, start);

      if (winner.enabled) {
        const replacement = formatKeptStatement(node.thenStatement, content, sf, indent, eol);
        candidateEdits.push({
          start,
          end,
          replacement,
          meta: { kind: ref.kind, line: ref.line, start, end },
          ...(ref.bindingId ? { bindingId: ref.bindingId } : {}),
          refKind: ref.kind,
        });
      } else if (node.elseStatement) {
        const replacement = ts.isIfStatement(node.elseStatement)
          ? content.slice(node.elseStatement.getStart(sf), node.elseStatement.getEnd())
          : formatKeptStatement(node.elseStatement, content, sf, indent, eol);
        candidateEdits.push({
          start,
          end,
          replacement,
          meta: { kind: ref.kind, line: ref.line, start, end },
          ...(ref.bindingId ? { bindingId: ref.bindingId } : {}),
          refKind: ref.kind,
        });
      } else {
        const range = computeFullLineRemovalRange(content, start, end);
        candidateEdits.push({
          start: range.start,
          end: range.end,
          replacement: "",
          meta: { kind: ref.kind, line: ref.line, start: range.start, end: range.end },
          ...(ref.bindingId ? { bindingId: ref.bindingId } : {}),
          refKind: ref.kind,
        });
      }
    } else if (
      (ref.kind === "boolean_ternary" || ref.kind === "variant_ternary") &&
      ts.isConditionalExpression(node)
    ) {
      let keepTrue: boolean;
      if (ref.kind === "boolean_ternary") {
        if (winner.kind !== "boolean") {
          skipped.push({ kind: ref.kind, line: ref.line, reason: "winner_kind_mismatch" });
          if (ref.bindingId) skippedBindings.add(ref.bindingId);
          continue;
        }
        keepTrue = winner.enabled;
      } else {
        if (winner.kind !== "variant") {
          skipped.push({ kind: ref.kind, line: ref.line, reason: "winner_kind_mismatch" });
          if (ref.bindingId) skippedBindings.add(ref.bindingId);
          continue;
        }
        const compareVal =
          ref.comparedTarget === "variant" ? winner.key : String(winner.value);
        const equalsLit = compareVal === ref.comparedLiteral;
        keepTrue = ref.operator === "===" ? equalsLit : !equalsLit;
      }

      const kept = keepTrue ? node.whenTrue : node.whenFalse;
      const keptText = content.slice(kept.getStart(sf), kept.getEnd());

      let start = node.getStart(sf);
      let end = node.getEnd();
      if (node.parent && ts.isJsxExpression(node.parent) && isJsxNode(kept)) {
        start = node.parent.getStart(sf);
        end = node.parent.getEnd();
      }

      candidateEdits.push({
        start,
        end,
        replacement: keptText,
        meta: { kind: ref.kind, line: ref.line, start, end },
        ...(ref.bindingId ? { bindingId: ref.bindingId } : {}),
        refKind: ref.kind,
      });
    }
  }

  // Filter strictly enclosed nested edits so outer edits apply cleanly first, deferring inner ones
  const asc = [...candidateEdits].sort(
    (a, b) => a.start - b.start || b.end - a.end,
  );
  const activeEdits: Array<TextEdit & { bindingId?: string }> = [];
  const bindingIdsDeferred = new Set<string>();
  let deferredNested = false;
  for (const ed of asc) {
    const enclosing = activeEdits.find(
      (outer) => ed.start >= outer.start && ed.end <= outer.end,
    );
    if (enclosing) {
      deferredNested = true;
      if (ed.bindingId) bindingIdsDeferred.add(ed.bindingId);
      continue;
    }
    activeEdits.push(ed);
  }

  // Only remove experiment_binding declarations when zero dependent edits were skipped or deferred
  for (const ref of allSupported) {
    if (ref.kind !== "experiment_binding") continue;
    if (
      ref.bindingId &&
      (skippedBindings.has(ref.bindingId) || bindingIdsDeferred.has(ref.bindingId))
    ) {
      continue;
    }
    const node = nodeBySpan.get(`${ref.start}:${ref.end}`);
    if (!node || !ts.isVariableStatement(node)) continue;
    const range = computeFullLineRemovalRange(
      content,
      node.getStart(sf),
      node.getEnd(),
    );
    const enclosed = activeEdits.some(
      (outer) => range.start >= outer.start && range.end <= outer.end,
    );
    if (enclosed) {
      deferredNested = true;
      continue;
    }
    activeEdits.push({
      start: range.start,
      end: range.end,
      replacement: "",
      meta: { kind: ref.kind, line: ref.line, start: range.start, end: range.end },
    });
  }

  if (activeEdits.length === 0) {
    return { output: content, changed: false, applied: [], skipped, deferredNested: false };
  }

  // Sort descending by start offset (CMD-10, CMD-6) and guard against partial overlaps
  const sorted = [...activeEdits].sort((a, b) => b.start - a.start);
  for (let i = 0; i < sorted.length - 1; i++) {
    const later = sorted[i]!;
    const earlier = sorted[i + 1]!;
    if (earlier.end > later.start) {
      throw new Error(
        `Overlapping codemod edit ranges in ${file}: [${earlier.start},${earlier.end}] and [${later.start},${later.end}]`,
      );
    }
  }

  let output = content;
  for (const edit of sorted) {
    output =
      output.slice(0, edit.start) + edit.replacement + output.slice(edit.end);
  }

  return {
    output,
    changed: output !== content,
    applied: activeEdits.map((e) => e.meta),
    skipped,
    deferredNested,
  };
}

export function applyCodemod(input: CodemodInput): CodemodResult {
  let current = input.content;
  const totalApplied: CodemodEdit[] = [];
  let firstSkipped: CodemodSkipped[] = [];

  for (let pass = 0; pass < 8; pass++) {
    const res = runSingleCodemodPass(input, current);
    if (pass === 0) {
      firstSkipped = res.skipped;
    }
    if (!res.changed) {
      break;
    }
    current = res.output;
    totalApplied.push(...res.applied);
    if (!res.deferredNested) {
      // Check if an experiment_binding became clean only on subsequent pass
      const followUp = runSingleCodemodPass(input, current);
      if (!followUp.changed) {
        break;
      }
      current = followUp.output;
      totalApplied.push(...followUp.applied);
      if (!followUp.deferredNested) {
        break;
      }
    }
  }

  return {
    output: current,
    changed: current !== input.content,
    applied: totalApplied,
    skipped: firstSkipped,
  };
}
