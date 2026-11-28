import ts from "typescript";
import type {
  ScanFinding,
  ScanResult,
  SourceFileInput,
  SupportedReference,
  TextMention,
} from "./types.js";

export interface ScanOptions {
  flagKey: string;
  methods?: {
    boolean?: string[];
    value?: string[];
  };
  receivers?: string[];
  variantValues?: Array<string | number | boolean>;
  strictReceivers?: boolean;
}

const DEFAULT_BOOLEAN_METHODS = ["hasFeature", "isFeatureEnabled"];
const DEFAULT_VALUE_METHODS = ["getValue", "getFeatureValue"];
const IGNORED_PATH_SEGMENTS = new Set([
  "node_modules",
  "dist",
  "build",
  "coverage",
  ".git",
]);
const SOURCE_EXTENSIONS = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"]);

function getExt(filePath: string): string {
  const idx = filePath.lastIndexOf(".");
  return idx === -1 ? "" : filePath.slice(idx).toLowerCase();
}

function isIgnoredPath(filePath: string): boolean {
  return filePath.split("/").some((seg) => IGNORED_PATH_SEGMENTS.has(seg));
}

function isTestFile(filePath: string): boolean {
  return /(?:^|\/)(?:tests|__tests__)\/|\.(?:test|spec)\.[cm]?[jt]sx?$/i.test(
    filePath,
  );
}

function getScriptKind(filePath: string): ts.ScriptKind {
  const ext = getExt(filePath);
  if (ext === ".tsx") return ts.ScriptKind.TSX;
  if (ext === ".jsx") return ts.ScriptKind.JSX;
  if (ext === ".js" || ext === ".mjs" || ext === ".cjs") return ts.ScriptKind.JS;
  return ts.ScriptKind.TS;
}

function unwrapParens(node: ts.Node): ts.Node {
  let cur = node;
  while (ts.isParenthesizedExpression(cur)) {
    cur = cur.expression;
  }
  return cur;
}

function walkUpParens(node: ts.Node): ts.Node {
  let cur = node;
  while (cur.parent && ts.isParenthesizedExpression(cur.parent)) {
    cur = cur.parent;
  }
  return cur;
}

function statementEndsAbruptly(stmt: ts.Statement): boolean {
  if (
    ts.isReturnStatement(stmt) ||
    ts.isThrowStatement(stmt) ||
    ts.isBreakStatement(stmt) ||
    ts.isContinueStatement(stmt)
  ) {
    return true;
  }
  if (ts.isBlock(stmt) && stmt.statements.length > 0) {
    const last = stmt.statements[stmt.statements.length - 1]!;
    return statementEndsAbruptly(last);
  }
  return false;
}

function getCallMethodInfo(
  node: ts.CallExpression,
  boolMethods: Set<string>,
  valueMethods: Set<string>,
  receivers?: Set<string>,
): { kind: "boolean" | "value"; method: string } | null {
  let method: string | null = null;
  if (ts.isPropertyAccessExpression(node.expression)) {
    method = node.expression.name.text;
    if (receivers && receivers.size > 0) {
      const recvText = node.expression.expression.getText();
      if (!receivers.has(recvText)) return null;
    }
  } else if (ts.isIdentifier(node.expression) && !receivers) {
    method = node.expression.text;
  }

  if (!method) return null;
  if (boolMethods.has(method)) return { kind: "boolean", method };
  if (valueMethods.has(method)) return { kind: "value", method };
  return null;
}

function lineNumberAt(sf: ts.SourceFile, pos: number): number {
  return sf.getLineAndCharacterOfPosition(pos).line + 1;
}

function scanCommentMentions(
  sf: ts.SourceFile,
  content: string,
  filePath: string,
  flagKey: string,
): TextMention[] {
  const mentions: TextMention[] = [];
  const scanner = ts.createScanner(
    ts.ScriptTarget.Latest,
    false,
    sf.languageVariant,
    content,
  );
  let token = scanner.scan();
  while (token !== ts.SyntaxKind.EndOfFileToken) {
    if (
      token === ts.SyntaxKind.SingleLineCommentTrivia ||
      token === ts.SyntaxKind.MultiLineCommentTrivia
    ) {
      const tokenText = scanner.getTokenText();
      if (tokenText.includes(flagKey)) {
        const startPos = scanner.getTokenStart();
        mentions.push({
          file: filePath,
          line: lineNumberAt(sf, startPos),
          kind: "comment",
        });
      }
    }
    token = scanner.scan();
  }
  return mentions;
}

function scanNonSourceMentions(
  filePath: string,
  content: string,
  flagKey: string,
): TextMention[] {
  const out: TextMention[] = [];
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    if (lines[i]!.includes(flagKey)) {
      out.push({ file: filePath, line: i + 1, kind: "non_source" });
    }
  }
  return out;
}

export function scanSources(
  files: SourceFileInput[],
  options: ScanOptions,
): ScanResult {
  const { flagKey } = options;
  const boolMethods = new Set(
    options.methods?.boolean ?? DEFAULT_BOOLEAN_METHODS,
  );
  const valueMethods = new Set(options.methods?.value ?? DEFAULT_VALUE_METHODS);
  const receivers = options.receivers?.length
    ? new Set(options.receivers)
    : undefined;

  const supportedRefs: SupportedReference[] = [];
  const uncertainRefs: Extract<ScanFinding, { scope: "flag" }>[] = [];
  const repoDynamicFindings: Extract<ScanFinding, { scope: "repository" }>[] = [];
  const testRefs: Array<SupportedReference | Extract<ScanFinding, { scope: "flag" }>> = [];
  const textMentions: TextMention[] = [];

  let filesScanned = 0;

  for (const file of files) {
    if (isIgnoredPath(file.path)) continue;
    filesScanned++;

    const ext = getExt(file.path);
    if (!SOURCE_EXTENSIONS.has(ext)) {
      textMentions.push(...scanNonSourceMentions(file.path, file.content, flagKey));
      continue;
    }

    const sf = ts.createSourceFile(
      file.path,
      file.content,
      ts.ScriptTarget.Latest,
      true,
      getScriptKind(file.path),
    );
    const inTest = isTestFile(file.path);

    const parseDiags =
      (sf as unknown as { parseDiagnostics?: ts.Diagnostic[] }).parseDiagnostics ??
      [];
    if (parseDiags.length > 0) {
      if (file.content.includes(flagKey)) {
        const finding: Extract<ScanFinding, { scope: "flag" }> = {
          scope: "flag",
          flagKey,
          file: file.path,
          line: 1,
          reason: "unparseable_file",
        };
        if (inTest) testRefs.push(finding);
        else uncertainRefs.push(finding);
      }
      continue;
    }

    textMentions.push(...scanCommentMentions(sf, file.content, file.path, flagKey));

    const handledLiterals = new Set<ts.Node>();

    const recordSupported = (ref: SupportedReference): void => {
      if (inTest) testRefs.push(ref);
      else supportedRefs.push(ref);
    };

    const recordUncertain = (
      node: ts.Node,
      reason: Extract<ScanFinding, { scope: "flag" }>["reason"],
    ): void => {
      const finding: Extract<ScanFinding, { scope: "flag" }> = {
        scope: "flag",
        flagKey,
        file: file.path,
        line: lineNumberAt(sf, node.getStart(sf)),
        reason,
      };
      if (inTest) testRefs.push(finding);
      else uncertainRefs.push(finding);
    };

    const visit = (node: ts.Node): void => {
      // 1. React useFlags([...]) hook calls (SCN-6)
      if (ts.isCallExpression(node)) {
        const calleeName = ts.isIdentifier(node.expression)
          ? node.expression.text
          : ts.isPropertyAccessExpression(node.expression)
            ? node.expression.name.text
            : null;
        if (
          calleeName === "useFlags" &&
          node.arguments[0] &&
          ts.isArrayLiteralExpression(node.arguments[0])
        ) {
          for (const el of node.arguments[0].elements) {
            if (ts.isStringLiteralLike(el) && el.text === flagKey) {
              handledLiterals.add(el);
              recordUncertain(el, "react_hook");
            }
          }
        }

        // 2. SDK read method calls
        const callInfo = getCallMethodInfo(node, boolMethods, valueMethods, receivers);
        if (callInfo && node.arguments.length >= 1) {
          const arg0 = node.arguments[0]!;
          if (!ts.isStringLiteralLike(arg0)) {
            if (!inTest) {
              repoDynamicFindings.push({
                scope: "repository",
                file: file.path,
                line: lineNumberAt(sf, node.getStart(sf)),
                reason: "unresolved_dynamic_flag_access",
              });
            }
          } else if (arg0.text === flagKey) {
            handledLiterals.add(arg0);
            const topExpr = walkUpParens(node);
            const parent = topExpr.parent;

            if (callInfo.kind === "boolean") {
              if (parent && ts.isIfStatement(parent) && parent.expression === topExpr) {
                if (!parent.elseStatement && statementEndsAbruptly(parent.thenStatement)) {
                  recordUncertain(node, "early_return_form");
                } else {
                  recordSupported({
                    file: file.path,
                    line: lineNumberAt(sf, node.getStart(sf)),
                    kind: "boolean_if",
                    method: callInfo.method,
                    start: parent.getStart(sf),
                    end: parent.getEnd(),
                  });
                }
              } else if (
                parent &&
                ts.isConditionalExpression(parent) &&
                parent.condition === topExpr
              ) {
                recordSupported({
                  file: file.path,
                  line: lineNumberAt(sf, node.getStart(sf)),
                  kind: "boolean_ternary",
                  method: callInfo.method,
                  start: parent.getStart(sf),
                  end: parent.getEnd(),
                });
              } else if (
                parent &&
                ts.isPrefixUnaryExpression(parent) &&
                parent.operator === ts.SyntaxKind.ExclamationToken
              ) {
                recordUncertain(node, "negated_condition");
              } else if (
                parent &&
                ts.isBinaryExpression(parent) &&
                (parent.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ||
                  parent.operatorToken.kind === ts.SyntaxKind.BarBarToken)
              ) {
                recordUncertain(node, "compound_condition");
              } else {
                recordUncertain(node, "unsupported_condition_shape");
              }
            } else {
              // Value method
              if (
                parent &&
                ts.isBinaryExpression(parent) &&
                (parent.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken ||
                  parent.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken)
              ) {
                const otherSide = unwrapParens(
                  parent.left === topExpr ? parent.right : parent.left,
                );
                const binTop = walkUpParens(parent);
                if (
                  ts.isStringLiteralLike(otherSide) &&
                  binTop.parent &&
                  ts.isConditionalExpression(binTop.parent) &&
                  binTop.parent.condition === binTop
                ) {
                  if (
                    options.variantValues !== undefined &&
                    !options.variantValues.includes(otherSide.text)
                  ) {
                    recordUncertain(node, "literal_matches_no_variant");
                  } else {
                    const op =
                      parent.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken
                        ? "==="
                        : "!==";
                    recordSupported({
                      file: file.path,
                      line: lineNumberAt(sf, node.getStart(sf)),
                      kind: "variant_ternary",
                      method: callInfo.method,
                      start: binTop.parent.getStart(sf),
                      end: binTop.parent.getEnd(),
                      comparedLiteral: otherSide.text,
                      operator: op,
                    });
                  }
                } else {
                  recordUncertain(node, "unsupported_condition_shape");
                }
              } else if (
                parent &&
                ts.isBinaryExpression(parent) &&
                (parent.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ||
                  parent.operatorToken.kind === ts.SyntaxKind.BarBarToken)
              ) {
                recordUncertain(node, "compound_condition");
              } else {
                recordUncertain(node, "unsupported_condition_shape");
              }
            }
          }
        }
      }

      // 3. Any other string literal matching flagKey (SCN-7)
      if (
        ts.isStringLiteralLike(node) &&
        node.text === flagKey &&
        !handledLiterals.has(node)
      ) {
        recordUncertain(node, "unclassified_literal");
      }

      ts.forEachChild(node, visit);
    };

    visit(sf);
  }

  return {
    flagKey,
    filesScanned,
    supportedRefs,
    uncertainRefs,
    repoDynamicFindings,
    testRefs,
    textMentions,
  };
}
