/** Application-only specialization of the pinned Atelier SDK 1.0.0.
 * Production VPNShop uses Regular exclusively. Keep the installed SDK, public
 * API and original Regular definition intact; strip unused variant data only.
 * Fail closed on a changed generator shape rather than rewriting unknown code.
 */
// The generated barrel is not an icon family. Leave its exports intact.
const familyPath = /\/node_modules\/@atelier\/icons\/dist\/generated\/icons\/(?!index\.js$)[a-z0-9-]+\.js$/;
const sourcePath = /\/(?:apps\/(?:web|admin)|packages\/ui)\/src\/.*\.tsx?$/;
const variants = new Set(["regular", "thin", "solid", "accent", "optical-16"]);

export function specializeRegular(ts, code, id) {
  const source = ts.createSourceFile(id, code, ts.ScriptTarget.ESNext, true, ts.ScriptKind.JS);
  const fail = message => { throw new Error("Atelier Regular build: " + id + ": " + message); };
  const declarations = source.statements.flatMap(s => ts.isVariableStatement(s) ? [...s.declarationList.declarations] : []);
  const matches = declarations.filter(d => ts.isIdentifier(d.name) && d.name.text === "definitions");
  if (matches.length !== 1 || !matches[0].initializer || !ts.isObjectLiteralExpression(matches[0].initializer)) fail("unsupported SDK definitions shape");
  const object = matches[0].initializer;
  const properties = new Map();
  for (const property of object.properties) {
    if (!ts.isPropertyAssignment(property) || !(ts.isStringLiteral(property.name) || ts.isIdentifier(property.name))) fail("unexpected variant property");
    const key = property.name.text;
    if (!variants.has(key) || properties.has(key)) fail("unexpected/duplicate variant " + key);
    properties.set(key,property);
  }
  for (const key of ["regular","thin","solid"]) if (!properties.has(key)) fail("required variant missing: " + key);
  const regular = properties.get("regular");
  if (!ts.isObjectLiteralExpression(regular.initializer)) fail("unexpected Regular definition");
  const keys = regular.initializer.properties.map(p => p.name?.text).sort();
  if (keys.join(",") !== "attrs,content") fail("unexpected Regular geometry shape");
  const factories = declarations.filter(d => d.initializer && ts.isCallExpression(d.initializer)
    && ts.isIdentifier(d.initializer.expression) && d.initializer.expression.text === "createIcon"
    && d.initializer.arguments.length === 2 && d.initializer.arguments[1].getText(source) === "definitions");
  if (factories.length !== 1) fail("unsupported SDK factory shape");
  // Exact original Regular property text, no SVG parsing, scaling or re-drawing.
  return code.slice(0,object.getStart(source)) + "{ " + regular.getText(source) + " }" + code.slice(object.end);
}

export function assertRegularSource(ts, code, id) {
  const source = ts.createSourceFile(id,code,ts.ScriptTarget.ESNext,true,id.endsWith(".tsx")?ts.ScriptKind.TSX:ts.ScriptKind.TS);
  function visit(node) {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)
        && /(?:@atelier\/icons|@vpn\/ui\/atelier)\/dynamic$/.test(node.moduleSpecifier.text))
      throw new Error("Atelier Regular build: dynamic registry is forbidden: "+id);
    if (ts.isJsxAttribute(node)) {
      const key=node.name.getText(source);
      if (key==="optical") throw new Error("Atelier Regular build: optical variants require explicit build-policy review: "+id);
      if (key==="weight") {
        const value=node.initializer;
        const literal=value && (ts.isStringLiteral(value)?value:ts.isJsxExpression(value)?value.expression:undefined);
        if (!literal || !ts.isStringLiteral(literal) || literal.text!=="regular")
          throw new Error("Atelier Regular build: non-Regular JSX weight requires explicit build-policy review: "+id);
      }
    }
    ts.forEachChild(node,visit);
  }
  visit(source);
}

export function atelierRegularBuild(ts) {
  const transformed = new Set();
  return {
    name:"mzt-atelier-regular",
    apply:"build",
    enforce:"pre",
    buildStart(){ transformed.clear(); },
    transform(code,id) {
      const path=id.replaceAll("\\","/").split("?")[0];
      if (sourcePath.test(path) && !/\.(test|spec)\./.test(path)) assertRegularSource(ts,code,path);
      if (!familyPath.test(path)) return null;
      const result=specializeRegular(ts,code,path);
      transformed.add(path);
      return {code:result,map:null};
    },
    generateBundle(){
      if(!transformed.size) throw new Error("Atelier Regular build: no pinned SDK family modules matched; review SDK layout");
      console.log("Atelier Regular build: specialized "+transformed.size+" SDK family modules before tree shaking");
    }
  };
}
