// Narrow lexical inventory; not a TypeScript dataflow or accessibility audit.
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../", import.meta.url));
const exceptions = new Map([
  ["apps/web/src/components/AuthPage/AuthModeCapsule.tsx", 1],
  ["apps/web/src/features/auth/pages/LoginPage.tsx", 1],
  ["apps/web/src/features/auth/pages/RegisterPage.tsx", 1],
]);
const raw = new Map(), literals = new Set(), dynamic = [];
let files = 0, buttons = 0, disclosures = 0, rails = 0;
async function scan(dir) {
  for (const entry of await readdir(dir,{withFileTypes:true})) {
    const absolute=join(dir,entry.name);
    if (entry.isDirectory()) { await scan(absolute); continue; }
    if (!/\.tsx$/.test(entry.name) || /\.test\./.test(entry.name)) continue;
    const path=relative(root,absolute).replaceAll("\\","/");
    const source=await readFile(absolute,"utf8");
    files++;
    assert.doesNotMatch(source, /\bconfirmationAppearance\b|\bappearance=["\x27]contour["\x27]|\bmz-action-contour\b/, path + ": semantic Contour is a shared Button/Disclosure default, not a local opt-in");
    const count=[...source.matchAll(/<button\b/g)].length;
    if(count) raw.set(path,count);
    buttons += [...source.matchAll(/<(?:Button|IconButton|LivingActionButton)\b/g)].length;
    disclosures += [...source.matchAll(/<Disclosure\b/g)].length;
    rails += [...source.matchAll(/<ActionRail\b/g)].length;
    if(path.startsWith("apps/admin/")) {
      assert.doesNotMatch(source, /className="mz-button"/, path + ": use a shared buttonClass variant on action links");
      for(const match of source.matchAll(/\boperation="([^"]+)"/g)) literals.add(match[1]);
      for(const match of source.matchAll(/\boperation=\{([^}\n]+)\}/g)) dynamic.push(path+":"+match[1]);
    }
  }
}
for(const dir of ["apps/admin/src","apps/web/src"]) await scan(join(root,dir));
const registry=await readFile(join(root,"apps/admin/src/command-presentation.ts"),"utf8");
const known=new Set([...registry.matchAll(/"([a-z][a-z_.]+)":\s*"[a-zA-Z]+"/g)].map(m=>m[1]));
for(const match of registry.matchAll(/operation\s*===\s*"([^"]+)"/g)) known.add(match[1]);
assert.deepEqual([...raw].sort(),[...exceptions].sort(),"Review native buttons; preserve approved auth navigation exceptions");
assert.deepEqual([...literals].filter(op=>!known.has(op)),[],"Review presentation for new command operations");
assert.deepEqual(dynamic.sort(),['apps/admin/src/AdminWorkspace.tsx:canReply ? "support.reply" : "support.action"'],"Review dynamic command presentation");
for(const op of ["support.reply","support.action"]) assert.ok(known.has(op));
console.log("MZT action inventory:",{files,buttons,disclosures,rails,nativeExceptions:[...raw],literalOperations:literals.size,dynamicSites:dynamic.length});
// RF-02D: prevent an added or removed List call site from silently escaping the reviewed screen matrix.
const workspace=await readFile(join(root,"apps/admin/src/AdminWorkspace.tsx"),"utf8");
const smoke=await readFile(join(root,"apps/admin/scripts/admin-browser-smoke.mjs"),"utf8");
assert.equal([...workspace.matchAll(/<List\b/g)].length,26,"Review new/removed List call sites and update RF-02D browser matrix");
assert.equal([...smoke.matchAll(/\blistActions:\s*\[/g)].length,27,"26 List routes and nested finance attempt variant need explicit action expectations");
// RF-03A: reviewed secondary actions must not regress to bare text.
const planActions=await readFile(join(root,"apps/admin/src/actions.tsx"),"utf8");
const ownerSupport=await readFile(join(root,"apps/web/src/features/account/SupportPages.tsx"),"utf8");
assert.ok(planActions.includes('<ActionRail label="Действия с кодом тарифа" appearance="unified">') && planActions.includes('<ActionRail label="Режим кода тарифа" appearance="individual"><Button variant="secondary"'),"Plan code mode actions use shared rail and visible standalone variant");
assert.ok(ownerSupport.includes('<Button variant="secondary" disabled={pending} onClick={() => setConfirmClose(true)}>'),"Close-ticket action remains visibly secondary and confirmation-gated");
// RF-03B: literal quiet buttons in the admin are reserved for the explicitly
// reviewed shell/auth controls and buttons enclosed by a visible rail. Dynamic
// quiet variants in support pagination only appear when both actions exist.
const quietExceptions=new Map([
  ["AdminWorkspace.tsx",1], // shell sign-out: RF-03N / protected desktop
  ["ReadListToolbar.tsx",1], // icon refresh with shared rail geometry
  ["actions.tsx",2], // both code actions inside unified rail
  ["session.tsx",1], // protected auth restart
]);
for(const name of await readdir(join(root,"apps/admin/src"))){
  if(!name.endsWith(".tsx")||name.endsWith(".test.tsx"))continue;
  const source=await readFile(join(root,"apps/admin/src",name),"utf8");
  assert.equal([...source.matchAll(/<Button\b[^>]*\bvariant="quiet"/g)].length,quietExceptions.get(name)??0,"Review literal quiet button variants in "+name);
  assert.doesNotMatch(source,/buttonClass\("quiet"\)/,"Standalone quiet action links need explicit review: "+name);
}

const sharedUI=await readFile(join(root,"packages/ui/src/index.tsx"),"utf8");
const contourCSS=await readFile(join(root,"packages/ui/src/action-contour.css"),"utf8");
assert.ok(sharedUI.includes("!compactIcon && actionAppearance !== undefined && isSemanticAction(actionAppearance)") && contourCSS.includes(".mz-disclosure--action.mz-action-contour[data-action-variant] > .mz-disclosure-trigger"),"Semantic Disclosure Contour stays centralized and excludes compact triggers");
