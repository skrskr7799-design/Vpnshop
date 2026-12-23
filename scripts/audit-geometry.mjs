// Narrow source guard for MZT geometry. Not a CSS parser or rendered-pixel audit.
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../",import.meta.url));
const owner = "packages/ui/src/geometry/geometry.css";
const failures = [];
const geometry = await readFile(join(root, owner), "utf8");
const tokens = new Set([...geometry.matchAll(/(--mzt-geometry-[\w-]+)\s*:/g)].map(m=>m[1]));
const radiusContract = {
  control:"14px",card:"18px",dialog:"22px",panel:"18px",dense:"10px",chip:"12px",menu:"16px",
  "capsule-rail":"18px","capsule-active":"14px","auth-rail":"var(--mzt-geometry-capsule-rail)",
  sheet:"26px","navigation-outer":"27px","navigation-inner":"19px",
  "cipher-card":"14px","cipher-dialog":"16px","cipher-panel":"16px",
  avatar:"12px","avatar-compact":"13px","avatar-large":"18px",
  cut:"20px",transition:"6px",stroke:"1px","cut-compact":"14px","transition-compact":"5px",
  chat:"12px","chat-tail":"4px","private-chat":"15px","private-tail":"5px",marker:"2px","opening-morph":"4px","switch-thumb":"7px",qr:".25rem",pill:"999px",
};
for (const [name,value] of Object.entries(radiusContract)) {
  assert.ok(geometry.includes("--mzt-geometry-"+name+": "+value+";"),"Geometry contract changed: "+name);
}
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
      for (const token of value.matchAll(/var\((--mzt-geometry-[\w-]+)\)/g)) {
        if (!tokens.has(token[1])) report("undefined geometry token: "+token[1],match.index);
      }
      // True circles, flush edges, and central variable references are allowed.
      const stripped = value.replace(/var\(--(?:mzt-geometry-[\w-]+|mz-(?:radius|card-radius|dialog-radius|soft-rail-radius|soft-active-radius)|mg-radius)\)/g,"0").trim();
      if (!/^(?:0|50%)(?:\s+(?:0|50%))*$/.test(stripped)) report("uncentralized radius: "+value,match.index);
    }
    if (path !== owner) for (const match of source.matchAll(/(?:^|[;{])\s*(--mzt-geometry-[\w-]+|--mg-radius)\s*:\s*([^;}]+)/gm)) {
      const [,name,value] = match;
      if (name === "--mg-radius" || (tokens.has(name) && !(
        (name === "--mzt-geometry-cut" && value.trim() === "var(--mzt-geometry-cut-compact)") ||
        (name === "--mzt-geometry-transition" && value.trim() === "var(--mzt-geometry-transition-compact)")
      ))) report("geometry value defined outside its owner: "+name,match.index);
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
