import ts from "typescript";
import type {
  ConversionEventReference,
  ScanFinding,
  ScanResult,
  SourceFileInput,
  SupportedReference,
  TextMention,
  UncertainReason,
} from "./types.js";

export interface ScanOptions {
  flagKey: string;
  methods?: {
    boolean?: string[];
    value?: string[];
    experiment?: string[];
    exposure?: string[];
    conversion?: string[];
  };
  receivers?: string[];
  variantValues?: Array<string | number | boolean>;
  variantKeys?: string[];
  strictReceivers?: boolean;
}

const DEFAULT_BOOLEAN_METHODS = ["hasFeature", "isFeatureEnabled"];
const DEFAULT_VALUE_METHODS = ["getValue", "getFeatureValue"];
const DEFAULT_EXPERIMENT_METHODS = ["getExperimentFlag", "useExperiment"];
const DEFAULT_EXPOSURE_METHODS = ["trackExposureEvent"];
const DEFAULT_CONVERSION_METHODS = ["trackEvent"];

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

function walkUpAwaitAndParens(node: ts.Node): ts.Node {
  let cur = node;
  while (
    cur.parent &&
    (ts.isParenthesizedExpression(cur.parent) || ts.isAwaitExpression(cur.parent))
  ) {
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

type CallMethodCategory = "boolean" | "value" | "experiment" | "exposure" | "conversion";

function getCallMethodInfo(
  node: ts.CallExpression,
  sets: {
    boolMethods: Set<string>;
    valueMethods: Set<string>;
    experimentMethods: Set<string>;
    exposureMethods: Set<string>;
    conversionMethods: Set<string>;
  },
  receivers?: Set<string>,
): { kind: CallMethodCategory; method: string } | null {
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
  if (sets.boolMethods.has(method)) return { kind: "boolean", method };
  if (sets.valueMethods.has(method)) return { kind: "value", method };
  if (sets.experimentMethods.has(method)) return { kind: "experiment", method };
  if (sets.exposureMethods.has(method)) return { kind: "exposure", method };
  if (sets.conversionMethods.has(method)) return { kind: "conversion", method };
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

function isRuntimeIdentifierRef(id: ts.Identifier): boolean {
  const p = id.parent;
  if (!p) return false;
  if (ts.isPropertyAccessExpression(p) && p.name === id) return false;
  if (ts.isPropertyAssignment(p) && p.name === id) return false;
  if (ts.isBindingElement(p) && p.propertyName === id) return false;
  if (ts.isMethodDeclaration(p) && p.name === id) return false;
  if (ts.isPropertyDeclaration(p) && p.name === id) return false;
  if (ts.isPropertySignature(p) && p.name === id) return false;
  if (ts.isTypeNode(p) || ts.isTypeQueryNode(p)) return false;
  return true;
}

function isScopeContainer(node: ts.Node): boolean {
  return (
    ts.isBlock(node) ||
    ts.isSourceFile(node) ||
    ts.isCaseClause(node) ||
    ts.isDefaultClause(node) ||
    ts.isModuleBlock(node)
  );
}

function collectScopeIdentifierRefs(
  scopeNode: ts.Node,
  declStmt: ts.VariableStatement,
  decl: ts.VariableDeclaration,
  varName: string,
  sf: ts.SourceFile,
): { refs: ts.Identifier[]; shadowed: boolean } {
  const refs: ts.Identifier[] = [];
  let shadowed = false;
  const declEnd = decl.getEnd();

  const visit = (node: ts.Node): void => {
    if (node === declStmt) return;

    if (
      (ts.isVariableDeclaration(node) ||
        ts.isParameter(node) ||
        ts.isFunctionDeclaration(node) ||
        ts.isClassDeclaration(node)) &&
      node.name &&
      ts.isIdentifier(node.name) &&
      node.name.text === varName
    ) {
      shadowed = true;
      return;
    }

    if (ts.isBindingElement(node) && ts.isIdentifier(node.name) && node.name.text === varName) {
      shadowed = true;
      return;
    }

    if (ts.isIdentifier(node) && node.text === varName && isRuntimeIdentifierRef(node)) {
      if (node.getStart(sf) < declEnd) {
        shadowed = true;
      } else {
        refs.push(node);
      }
      return;
    }

    ts.forEachChild(node, visit);
  };

  visit(scopeNode);
  return { refs, shadowed };
}

export function scanSources(
  files: SourceFileInput[],
  options: ScanOptions,
): ScanResult {
  const { flagKey } = options;
  const methodSets = {
    boolMethods: new Set(options.methods?.boolean ?? DEFAULT_BOOLEAN_METHODS),
    valueMethods: new Set(options.methods?.value ?? DEFAULT_VALUE_METHODS),
    experimentMethods: new Set(
      options.methods?.experiment ?? DEFAULT_EXPERIMENT_METHODS,
    ),
    exposureMethods: new Set(
      options.methods?.exposure ?? DEFAULT_EXPOSURE_METHODS,
    ),
    conversionMethods: new Set(
      options.methods?.conversion ?? DEFAULT_CONVERSION_METHODS,
    ),
  };
  const receivers = options.receivers?.length
    ? new Set(options.receivers)
    : undefined;

  const supportedRefs: SupportedReference[] = [];
  const uncertainRefs: Extract<ScanFinding, { scope: "flag" }>[] = [];
  const repoDynamicFindings: Extract<ScanFinding, { scope: "repository" }>[] = [];
  const testRefs: Array<SupportedReference | Extract<ScanFinding, { scope: "flag" }>> = [];
  const textMentions: TextMention[] = [];
  const conversionRefs: ConversionEventReference[] = [];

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
    const supportedExposureRanges: Array<{ start: number; end: number }> = [];
    const tentativeExposures: Array<{
      stmt: ts.ExpressionStatement;
      ref: SupportedReference;
      anchor: ts.Node;
    }> = [];
    const uncertainConditionAncestors = new Set<ts.Node>();
    const pendingBindings: Array<{
      decl: ts.VariableDeclaration;
      method: string;
    }> = [];

    const hasUncertainAncestor = (node: ts.Node): boolean => {
      let cur = node.parent;
      while (cur) {
        if (uncertainConditionAncestors.has(cur)) return true;
        cur = cur.parent;
      }
      return false;
    };

    const recordSupported = (ref: SupportedReference): void => {
      if (inTest) testRefs.push(ref);
      else supportedRefs.push(ref);
    };

    const recordUncertain = (node: ts.Node, reason: UncertainReason): void => {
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

    const markEnclosingBranchUncertain = (node: ts.Node): void => {
      let cur = node.parent;
      while (cur) {
        if (ts.isIfStatement(cur) || ts.isConditionalExpression(cur)) {
          uncertainConditionAncestors.add(cur);
          break;
        }
        cur = cur.parent;
      }
    };

    const classifyConditionExpression = (
      targetExpr: ts.Node,
      anchorNode: ts.Node,
      methodLabel: string,
      valueKind: "boolean" | "value",
      comparedTarget: "value" | "variant" = "value",
      bindingId?: string,
    ): "supported" | "uncertain" => {
      const topExpr = walkUpParens(targetExpr);
      const parent = topExpr.parent;

      if (valueKind === "boolean") {
        if (parent && ts.isIfStatement(parent) && parent.expression === topExpr) {
          if (!parent.elseStatement && statementEndsAbruptly(parent.thenStatement)) {
            uncertainConditionAncestors.add(parent);
            recordUncertain(anchorNode, "early_return_form");
            return "uncertain";
          }
          recordSupported({
            file: file.path,
            line: lineNumberAt(sf, anchorNode.getStart(sf)),
            kind: "boolean_if",
            method: methodLabel,
            start: parent.getStart(sf),
            end: parent.getEnd(),
            ...(bindingId ? { bindingId } : {}),
          });
          return "supported";
        }
        if (
          parent &&
          ts.isConditionalExpression(parent) &&
          parent.condition === topExpr
        ) {
          recordSupported({
            file: file.path,
            line: lineNumberAt(sf, anchorNode.getStart(sf)),
            kind: "boolean_ternary",
            method: methodLabel,
            start: parent.getStart(sf),
            end: parent.getEnd(),
            ...(bindingId ? { bindingId } : {}),
          });
          return "supported";
        }
        if (
          parent &&
          ts.isPrefixUnaryExpression(parent) &&
          parent.operator === ts.SyntaxKind.ExclamationToken
        ) {
          markEnclosingBranchUncertain(parent);
          recordUncertain(anchorNode, "negated_condition");
          return "uncertain";
        }
        if (
          parent &&
          ts.isBinaryExpression(parent) &&
          (parent.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ||
            parent.operatorToken.kind === ts.SyntaxKind.BarBarToken)
        ) {
          markEnclosingBranchUncertain(parent);
          recordUncertain(anchorNode, "compound_condition");
          return "uncertain";
        }
        markEnclosingBranchUncertain(anchorNode);
        recordUncertain(anchorNode, "unsupported_condition_shape");
        return "uncertain";
      }

      // Value / variant comparison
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
          const allowedSet =
            comparedTarget === "variant"
              ? options.variantKeys
              : options.variantValues;
          if (
            allowedSet !== undefined &&
            !allowedSet.map((v) => String(v)).includes(otherSide.text)
          ) {
            recordUncertain(anchorNode, "literal_matches_no_variant");
            return "uncertain";
          }
          const op =
            parent.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken
              ? "==="
              : "!==";
          recordSupported({
            file: file.path,
            line: lineNumberAt(sf, anchorNode.getStart(sf)),
            kind: "variant_ternary",
            method: methodLabel,
            start: binTop.parent.getStart(sf),
            end: binTop.parent.getEnd(),
            comparedLiteral: otherSide.text,
            operator: op,
            comparedTarget,
            ...(bindingId ? { bindingId } : {}),
          });
          return "supported";
        }
        recordUncertain(anchorNode, "unsupported_condition_shape");
        return "uncertain";
      }

      if (
        parent &&
        ts.isBinaryExpression(parent) &&
        (parent.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ||
          parent.operatorToken.kind === ts.SyntaxKind.BarBarToken)
      ) {
        recordUncertain(anchorNode, "compound_condition");
        return "uncertain";
      }

      recordUncertain(anchorNode, "unsupported_condition_shape");
      return "uncertain";
    };

    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node)) {
        const calleeName = ts.isIdentifier(node.expression)
          ? node.expression.text
          : ts.isPropertyAccessExpression(node.expression)
            ? node.expression.name.text
            : null;

        // 1. React useFlags([...]) hook calls (SCN-6)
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

        // 2. Flagsmith SDK calls
        const callInfo = getCallMethodInfo(node, methodSets, receivers);
        if (callInfo) {
          if (callInfo.kind === "conversion") {
            const arg0 = node.arguments[0];
            if (arg0 && ts.isStringLiteralLike(arg0) && arg0.text === flagKey) {
              handledLiterals.add(arg0);
            }
            if (!inTest) {
              conversionRefs.push({
                eventName: arg0 && ts.isStringLiteralLike(arg0) ? arg0.text : null,
                file: file.path,
                line: lineNumberAt(sf, node.getStart(sf)),
                method: callInfo.method,
              });
            }
          } else if (node.arguments.length >= 1) {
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

              if (callInfo.kind === "boolean" || callInfo.kind === "value") {
                classifyConditionExpression(
                  node,
                  node,
                  callInfo.method,
                  callInfo.kind,
                  "value",
                );
              } else if (callInfo.kind === "exposure") {
                const topExpr = walkUpAwaitAndParens(node);
                if (
                  topExpr.parent &&
                  ts.isExpressionStatement(topExpr.parent) &&
                  !hasUncertainAncestor(topExpr.parent)
                ) {
                  const stmtStart = topExpr.parent.getStart(sf);
                  const stmtEnd = topExpr.parent.getEnd();
                  const expRef: SupportedReference = {
                    file: file.path,
                    line: lineNumberAt(sf, node.getStart(sf)),
                    kind: "exposure_tracking",
                    method: callInfo.method,
                    start: stmtStart,
                    end: stmtEnd,
                  };
                  supportedExposureRanges.push({ start: stmtStart, end: stmtEnd });
                  tentativeExposures.push({
                    stmt: topExpr.parent,
                    ref: expRef,
                    anchor: node,
                  });
                  recordSupported(expRef);
                } else {
                  recordUncertain(node, "unsupported_condition_shape");
                }
              } else if (callInfo.kind === "experiment") {
                const topExpr = walkUpAwaitAndParens(node);
                const parent = topExpr.parent;
                if (
                  parent &&
                  ts.isPropertyAccessExpression(parent) &&
                  parent.expression === topExpr
                ) {
                  const prop = parent.name.text;
                  if (prop === "enabled") {
                    classifyConditionExpression(
                      parent,
                      parent,
                      `${callInfo.method}.enabled`,
                      "boolean",
                    );
                  } else if (prop === "value" || prop === "variant") {
                    classifyConditionExpression(
                      parent,
                      parent,
                      `${callInfo.method}.${prop}`,
                      "value",
                      prop,
                    );
                  } else {
                    recordUncertain(parent, "unsupported_condition_shape");
                  }
                } else if (
                  parent &&
                  ts.isVariableDeclaration(parent) &&
                  parent.initializer === topExpr
                ) {
                  pendingBindings.push({ decl: parent, method: callInfo.method });
                } else {
                  recordUncertain(node, "unsupported_condition_shape");
                }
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

    // Resolve bound `const flag = getExperimentFlag("key") | useExperiment("key")` bindings (SCN-17)
    for (const binding of pendingBindings) {
      const { decl, method } = binding;
      const declList = decl.parent;
      const varStmt = declList?.parent;
      if (
        !declList ||
        !ts.isVariableDeclarationList(declList) ||
        (declList.flags & ts.NodeFlags.Const) === 0 ||
        declList.declarations.length !== 1 ||
        !varStmt ||
        !ts.isVariableStatement(varStmt) ||
        !ts.isIdentifier(decl.name) ||
        !varStmt.parent ||
        !isScopeContainer(varStmt.parent)
      ) {
        recordUncertain(decl, "unsupported_condition_shape");
        continue;
      }

      const bindingId = `${varStmt.getStart(sf)}:${varStmt.getEnd()}`;
      const { refs, shadowed } = collectScopeIdentifierRefs(
        varStmt.parent,
        varStmt,
        decl,
        decl.name.text,
        sf,
      );

      if (shadowed || refs.length === 0) {
        recordUncertain(decl, "unsupported_condition_shape");
        continue;
      }

      let allEliminated = true;
      let consumedOrSupportedCount = 0;

      for (const refId of refs) {
        const refStart = refId.getStart(sf);
        const refEnd = refId.getEnd();
        const insideExposure = supportedExposureRanges.some(
          (r) => refStart >= r.start && refEnd <= r.end,
        );
        if (insideExposure) {
          consumedOrSupportedCount++;
          continue;
        }

        const idTop = walkUpParens(refId);
        if (
          idTop.parent &&
          ts.isPropertyAccessExpression(idTop.parent) &&
          idTop.parent.expression === idTop
        ) {
          const propName = idTop.parent.name.text;
          if (propName === "enabled") {
            const cls = classifyConditionExpression(
              idTop.parent,
              idTop.parent,
              `${method}.enabled`,
              "boolean",
              "value",
              bindingId,
            );
            if (cls === "supported") consumedOrSupportedCount++;
            else allEliminated = false;
            continue;
          }
          if (propName === "value" || propName === "variant") {
            const cls = classifyConditionExpression(
              idTop.parent,
              idTop.parent,
              `${method}.${propName}`,
              "value",
              propName,
              bindingId,
            );
            if (cls === "supported") consumedOrSupportedCount++;
            else allEliminated = false;
            continue;
          }
        }

        allEliminated = false;
        recordUncertain(refId, "unsupported_condition_shape");
      }

      if (allEliminated && consumedOrSupportedCount > 0) {
        recordSupported({
          file: file.path,
          line: lineNumberAt(sf, varStmt.getStart(sf)),
          kind: "experiment_binding",
          method,
          start: varStmt.getStart(sf),
          end: varStmt.getEnd(),
          bindingId,
        });
      }
    }

    // Downgrade tentative exposure_tracking calls enclosed inside bound-variable uncertain branches
    for (const exp of tentativeExposures) {
      if (hasUncertainAncestor(exp.stmt)) {
        const targetArr = inTest ? testRefs : supportedRefs;
        const idx = targetArr.indexOf(exp.ref);
        if (idx !== -1) targetArr.splice(idx, 1);
        recordUncertain(exp.anchor, "unsupported_condition_shape");
      }
    }
  }

  return {
    flagKey,
    filesScanned,
    supportedRefs,
    uncertainRefs,
    repoDynamicFindings,
    testRefs,
    textMentions,
    conversionRefs,
  };
}
