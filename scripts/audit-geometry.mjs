// Narrow source guard for MZT geometry. Not a CSS parser or rendered-pixel audit.
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../",import.meta.url));
const owner = "packages/ui/src/geometry/geometry.css";
const failures = [];
let files = 0, declarations = 0;
async function scan(dir) {
  for (const entry of await readdir(dir,{withFileTypes:true})) {
    const absolute = join(dir,entry.name);
    if (entry.isDirectory()) { await scan(absolute); continue; }
    if (!/\.(css|tsx?|jsx?)$/.test(entry.name) || /\.test\./.test(entry.name)) continue;
    const path = relative(root,absolute).replaceAll("\\","/");
    const source = await readFile(absolute,"utf8");
    files++;
    const report = (message,index) => failures.push(path+":"+ (source.slice(0,index).split("\n").length)+": "+message);
    for (const match of source.matchAll(/\bmz-cut(?:--[\w-]+)?\b|--mzt-cut-[\w-]+|--mz-cut-size|--mz-angle\b/g)) report("retired hard-cut API",match.index);
    if (!path.endsWith(".css")) {
      for (const match of source.matchAll(/\b(?:borderRadius|borderTopLeftRadius|borderTopRightRadius|borderBottomLeftRadius|borderBottomRightRadius|clipPath)\s*:/g)) report("review inline geometry; use central CSS",match.index);
      continue;
    }
    for (const match of source.matchAll(/(?:^|[;{])\s*(border(?:-[\w-]+)?-radius|border-radius)\s*:\s*([^;}]+)/gm)) {
      declarations++;
      const value = match[2].trim();
      // True circles, flush edges, and central variable references are allowed.
      const stripped = value.replace(/var\(--(?:mzt-geometry-[\w-]+|mz-(?:radius|card-radius|dialog-radius|soft-rail-radius|soft-active-radius)|mg-radius)\)/g,"0").trim();
      if (!/^(?:0|50%)(?:\s+(?:0|50%))*$/.test(stripped)) report("uncentralized radius: "+value,match.index);
    }
    for (const match of source.matchAll(/(?:^|[;{])\s*clip-path\s*:\s*([^;}]+)/gm)) {
      const value=match[1].trim();
      if (path!==owner && value!=="none" && value!=="inset(50%)") report("noncentral clip-path: "+value,match.index);
    }
  }
}
for (const dir of ["packages/ui/src","apps/web/src","apps/admin/src"]) await scan(join(root,dir));
console.log("MZT geometry inventory:",files,"source files,",declarations,"radius declarations,",failures.length,"violations");
assert.deepEqual(failures,[]);
