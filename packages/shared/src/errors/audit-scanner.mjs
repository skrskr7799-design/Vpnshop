import ts from "typescript";

const codePattern = /^[A-Z][A-Z0-9_]+$/;
function nameOf(node) {
  return node && (ts.isIdentifier(node) || ts.isStringLiteralLike(node)) ? node.text : undefined;
}
function property(object, name) {
  return object.properties.find(node => ts.isPropertyAssignment(node) && nameOf(node.name) === name)?.initializer;
}
function unwrap(node) {
  while (node && (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isNonNullExpression(node))) node = node.expression;
  return node;
}
export function scanErrorSites(path, text) {
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, path.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const sites = [];
  function record(expression, kind, at) {
    const node = unwrap(expression);
    if (node && ts.isConditionalExpression(node)) {
      record(node.whenTrue, kind, at);
      record(node.whenFalse, kind, at);
      return;
    }
    // A nullish fallback is a possible code; the left side still needs review.
    if (node && ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken) {
      record(node.left, kind, at);
      record(node.right, kind, at);
      return;
    }
    const code = node && ts.isStringLiteralLike(node) && codePattern.test(node.text) ? node.text : null;
    sites.push({ path, line: source.getLineAndCharacterOfPosition(at.getStart(source)).line + 1, kind, code });
  }
  function visit(node) {
    if (ts.isNewExpression(node) && ["AppError", "ApiError"].includes(nameOf(node.expression))) {
      record(node.arguments?.[1], nameOf(node.expression), node);
    }
    if (ts.isObjectLiteralExpression(node)) {
      const error = unwrap(property(node, "error"));
      if (error && ts.isObjectLiteralExpression(error)) {
        const code = property(error, "code");
        if (code) record(code, "error-envelope", node);
      }
    }
    if (ts.isCallExpression(node) && nameOf(node.expression) === "toWeb") {
      const args = unwrap(node.arguments[2]);
      if (args && ts.isObjectLiteralExpression(args)) {
        const code = property(args, "error");
        if (code) record(code, "oauth-redirect", node);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return sites;
}
export function registryCodes(path, text, exportedName) {
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  for (const statement of source.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (nameOf(declaration.name) !== exportedName) continue;
      let object = declaration.initializer;
      while (object && (ts.isSatisfiesExpression(object) || ts.isAsExpression(object) || ts.isParenthesizedExpression(object))) object = object.expression;
      if (!object || !ts.isObjectLiteralExpression(object)) throw new Error("Unsupported registry shape: " + path);
      const codes = object.properties.map(node => {
        const name = ts.isPropertyAssignment(node) ? nameOf(node.name) : undefined;
        if (!name || !codePattern.test(name)) throw new Error("Non-literal registry key: " + path);
        return name;
      });
      if (new Set(codes).size !== codes.length) throw new Error("Duplicate registry keys: " + path);
      return codes;
    }
  }
  throw new Error("Missing registry: " + path);
}
export function siteKey(site) {
  return [site.path, site.kind, site.code].join(":");
}
export function compareCoverage(current, baseline, known, baselineKnown = known) {
  const priorGaps = new Set(baseline.filter(site => site.code && !baselineKnown.has(site.code)).map(siteKey));
  const gaps = current.filter(site => site.code && !known.has(site.code));
  return {
    gaps,
    newGaps: gaps.filter(site => !priorGaps.has(siteKey(site))),
    dynamic: current.filter(site => site.code === null),
  };
}
