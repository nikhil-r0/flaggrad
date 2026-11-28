import ts from "typescript";
import { scanSources } from "./scanner.js";
import type { CodemodEdit, CodemodResult, CodemodSkipped, Winner } from "./types.js";

export interface CodemodInput {
  file: string;
  content: string;
  flagKey: string;
  winner: Winner;
  variantValues?: Array<string | number | boolean>;
  methods?: {
    boolean?: string[];
    value?: string[];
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
  let inner = rawInner.replace(/^\r?\n/, "").replace(/\r?\n[ \t]*$/, "");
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

export function applyCodemod(input: CodemodInput): CodemodResult {
  const { file, content, flagKey, winner } = input;
  const eol = content.includes("\r\n") ? "\r\n" : "\n";

  const scan = scanSources([{ path: file, content }], {
    flagKey,
    ...(input.variantValues ? { variantValues: input.variantValues } : {}),
    ...(input.methods ? { methods: input.methods } : {}),
    ...(input.receivers ? { receivers: input.receivers } : {}),
  });

  const allSupported = [
    ...scan.supportedRefs,
    ...scan.testRefs.filter((r): r is typeof scan.supportedRefs[number] => "kind" in r),
  ];

  if (allSupported.length === 0) {
    const skipped: CodemodSkipped[] = [];
    for (const u of scan.uncertainRefs) {
      skipped.push({ kind: u.reason, line: u.line, reason: u.reason });
    }
    return { output: content, changed: false, applied: [], skipped };
  }

  const sf = ts.createSourceFile(
    file,
    content,
    ts.ScriptTarget.Latest,
    true,
    getScriptKind(file),
  );

  // Map start -> AST node for fast exact lookup
  const nodeByStart = new Map<string, ts.Node>();
  const indexNodes = (node: ts.Node): void => {
    nodeByStart.set(`${node.getStart(sf)}:${node.getEnd()}`, node);
    ts.forEachChild(node, indexNodes);
  };
  indexNodes(sf);

  const edits: TextEdit[] = [];
  const skipped: CodemodSkipped[] = [];

  for (const ref of allSupported) {
    const node = nodeByStart.get(`${ref.start}:${ref.end}`);
    if (!node) continue;

    if (ref.kind === "boolean_if" && ts.isIfStatement(node)) {
      if (winner.kind !== "boolean") {
        skipped.push({ kind: ref.kind, line: ref.line, reason: "winner_kind_mismatch" });
        continue;
      }

      const start = node.getStart(sf);
      const end = node.getEnd();
      const indent = getLeadingIndent(content, start);

      if (winner.enabled) {
        const replacement = formatKeptStatement(
          node.thenStatement,
          content,
          sf,
          indent,
          eol,
        );
        edits.push({
          start,
          end,
          replacement,
          meta: { kind: ref.kind, line: ref.line, start, end },
        });
      } else if (node.elseStatement) {
        const replacement = ts.isIfStatement(node.elseStatement)
          ? content.slice(
              node.elseStatement.getStart(sf),
              node.elseStatement.getEnd(),
            )
          : formatKeptStatement(node.elseStatement, content, sf, indent, eol);
        edits.push({
          start,
          end,
          replacement,
          meta: { kind: ref.kind, line: ref.line, start, end },
        });
      } else {
        // Remove entire `if (...) { ... }` statement + line indent & trailing newline
        const lineStart = content.lastIndexOf("\n", Math.max(0, start - 1)) + 1;
        const hasOnlyWsBefore = /^[ \t]*$/.test(content.slice(lineStart, start));
        let removeStart = hasOnlyWsBefore ? lineStart : start;
        let removeEnd = end;
        if (hasOnlyWsBefore) {
          if (content.slice(end, end + 2) === "\r\n") removeEnd = end + 2;
          else if (content[end] === "\n") removeEnd = end + 1;
        }
        edits.push({
          start: removeStart,
          end: removeEnd,
          replacement: "",
          meta: { kind: ref.kind, line: ref.line, start: removeStart, end: removeEnd },
        });
      }
    } else if (
      (ref.kind === "boolean_ternary" || ref.kind === "variant_ternary") &&
      ts.isConditionalExpression(node)
    ) {
      let keepTrue: boolean;
      if (ref.kind === "boolean_ternary") {
        if (winner.kind !== "boolean") {
          skipped.push({
            kind: ref.kind,
            line: ref.line,
            reason: "winner_kind_mismatch",
          });
          continue;
        }
        keepTrue = winner.enabled;
      } else {
        if (winner.kind !== "variant") {
          skipped.push({
            kind: ref.kind,
            line: ref.line,
            reason: "winner_kind_mismatch",
          });
          continue;
        }
        const equalsLit = String(winner.value) === ref.comparedLiteral;
        keepTrue = ref.operator === "===" ? equalsLit : !equalsLit;
      }

      const kept = keepTrue ? node.whenTrue : node.whenFalse;
      const keptText = content.slice(kept.getStart(sf), kept.getEnd());

      // Unwrap enclosing JSX expression container `{cond ? <A/> : <B/>}` -> `<A/>` (CMD-12)
      let start = node.getStart(sf);
      let end = node.getEnd();
      if (node.parent && ts.isJsxExpression(node.parent) && isJsxNode(kept)) {
        start = node.parent.getStart(sf);
        end = node.parent.getEnd();
      }

      edits.push({
        start,
        end,
        replacement: keptText,
        meta: { kind: ref.kind, line: ref.line, start, end },
      });
    }
  }

  if (edits.length === 0) {
    return { output: content, changed: false, applied: [], skipped };
  }

  // Sort descending by start offset (CMD-10, CMD-6) and guard against overlaps
  const sorted = [...edits].sort((a, b) => b.start - a.start);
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
    applied: edits.map((e) => e.meta),
    skipped,
  };
}
