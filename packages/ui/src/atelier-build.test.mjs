import ts from "typescript";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { specializeRegular, assertRegularSource, atelierRegularBuild } from "./atelier-build.mjs";
const regular = '"regular": { attrs: { stroke: "currentColor" }, content: jsx("path", { d: "M1 2L3 4" }) }';
const input = 'import { createIcon } from "../../engine.js";\nconst definitions = {"thin": { attrs: {}, content: "thin-only" }, '+regular+', "solid": { attrs: {}, content: "solid-only" }, "accent": {attrs:{},content:"accent-only"}};\nexport const TestIcon = /* @__PURE__ */ createIcon("TestIcon", definitions);';
const id = "/repo/node_modules/@atelier/icons/dist/generated/icons/test.js";
describe("Atelier pinned Regular production specialization",()=>{
  it("preserves exact Regular property and factory call, strips other data",()=>{
    const output=specializeRegular(ts,input,id);
    expect(output).toContain("{ "+regular+" }");
    expect(output).toContain('createIcon("TestIcon", definitions)');
    for(const key of ["thin-only","solid-only","accent-only"])expect(output).not.toContain(key);
  });
  it("fails closed on changed SDK generator shape",()=>{
    expect(()=>specializeRegular(ts,input.replace('"regular":','"other":'),id)).toThrow(/unexpected/);
    expect(()=>specializeRegular(ts,input.replace('createIcon("TestIcon", definitions)','otherFactory("TestIcon", definitions)'),id)).toThrow(/factory/);
    expect(()=>specializeRegular(ts,input.replace('const definitions','const families'),id)).toThrow(/definitions/);
  });
  it("only transforms pinned family module paths and requires a match",()=>{
    const plugin=atelierRegularBuild(ts);
    plugin.buildStart();
    expect(plugin.transform(input,"/repo/other.js")).toBeNull();
    expect(plugin.transform('export { TestIcon } from "./test.js";',id.replace("test.js","index.js"))).toBeNull();
    expect(()=>plugin.generateBundle()).toThrow(/no pinned/);
    expect(plugin.transform(input,id)?.code).toContain("{ "+regular+" }");
    expect(()=>plugin.generateBundle()).not.toThrow();
  });
  it("rejects explicit non-Regular weight, optical and dynamic registry imports",()=>{
    const path="/repo/apps/web/src/example.tsx";
    expect(()=>assertRegularSource(ts,'const x=<Glyph weight="regular" size={16}/>;',path)).not.toThrow();
    expect(()=>assertRegularSource(ts,'const x=<Glyph weight="solid"/>;',path)).toThrow(/weight/);
    expect(()=>assertRegularSource(ts,'const x=<Glyph optical={16}/>;',path)).toThrow(/optical/);
    expect(()=>assertRegularSource(ts,'import { Icon } from "@atelier/icons/dynamic";',path)).toThrow(/dynamic/);
  });
});

it("specializes every actual vendored family and leaves the generated barrel untouched",()=>{
  const entry = fileURLToPath(import.meta.resolve("@atelier/icons/react"));
  const dir = join(dirname(entry),"generated","icons");
  const files = readdirSync(dir).filter(name=>name.endsWith(".js"));
  expect(files).toContain("index.js");
  const plugin=atelierRegularBuild(ts);
  plugin.buildStart();
  const barrel=join(dir,"index.js");
  expect(plugin.transform(readFileSync(barrel,"utf8"),barrel)).toBeNull();
  const families=files.filter(name=>name!=="index.js");
  expect(families).toHaveLength(400);
  const getDefinitions=(code,path)=>{
    const source=ts.createSourceFile(path,code,ts.ScriptTarget.ESNext,true,ts.ScriptKind.JS);
    const decl=source.statements.flatMap(s=>ts.isVariableStatement(s)?[...s.declarationList.declarations]:[]).find(d=>d.name.getText(source)==="definitions");
    expect(decl?.initializer&&ts.isObjectLiteralExpression(decl.initializer)).toBe(true);
    return decl.initializer.properties.map(p=>({key:p.name.text,source:p.getText(source)}));
  };
  let reduced=0;
  for(const name of families){
    const path=join(dir,name);
    const before=readFileSync(path,"utf8");
    const result=plugin.transform(before,path);
    expect(result?.code,name).toBeTruthy();
    const original=getDefinitions(before,path).find(p=>p.key==="regular");
    expect(original,name).toBeTruthy();
    expect(getDefinitions(result.code,path),name).toEqual([original]);
    expect(result.code.length,name).toBeLessThan(before.length);
    reduced+=before.length-result.code.length;
  }
  expect(reduced).toBeGreaterThan(0);
  expect(()=>plugin.generateBundle()).not.toThrow();
});
