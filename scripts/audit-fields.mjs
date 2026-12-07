// Lexical inventory: literal JSX sites, not rendered counts or an AST/accessibility proof.
import assert from "node:assert/strict";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../", import.meta.url));
const tags = /<(input|select|textarea|Input|Select|Textarea|Field|PasswordField|PasswordInput|FormField|LivingInput|PrecisionInput|Checkbox|Switch|MessageComposer|EmptyState|SemanticEmptyState|Skeleton|LoadingIndicator|ErrorState|PageStatus|Spinner|LoadState|RequestState|QuietLoad|StructuralSkeleton|LivingRefresh)\b/g;
const files = [], rawControls = [], implicitLabels = [];
async function scan(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const absolute = join(dir, entry.name);
    if (entry.isDirectory()) { await scan(absolute); continue; }
    if (!/\.tsx?$/.test(entry.name) || /\.(test|spec)\./.test(entry.name)) continue;
    const path = relative(root, absolute).replaceAll("\\", "/");
    const source = await readFile(absolute, "utf8"), counts = {};
    for (const match of source.matchAll(tags)) {
      counts[match[1]] = (counts[match[1]] ?? 0) + 1;
      if (/^(input|select|textarea)$/.test(match[1])) {
        const line = source.slice(0, match.index).split("\n").length;
        rawControls.push({ path, line, tag: match[1], source: source.split("\n")[line - 1].trim() });
      }
    }
    for (const [index,line] of source.split("\n").entries()) {
      if (/<label[^>]*>.*<(Input|Select|Textarea|PasswordInput)\b/.test(line)) implicitLabels.push({ path, line: index + 1, source: line.trim() });
    }
    files.push({ path, counts });
  }
}
for (const dir of ["apps/web/src","apps/admin/src","packages/ui/src"]) await scan(join(root, dir));
files.sort((a,b) => a.path.localeCompare(b.path));
rawControls.sort((a,b) => a.path.localeCompare(b.path) || a.line-b.line);
implicitLabels.sort((a,b) => a.path.localeCompare(b.path) || a.line-b.line);
for (const entry of ["apps/web/src/main.tsx","apps/admin/src/main.tsx"]) {
  const source = await readFile(join(root,entry),"utf8");
  assert.ok(source.includes('import "@vpn/ui/fields/style.css";'), entry+" must load shared field CSS");
  assert.ok(!source.includes("@vpn/ui/empty"), entry+" must not eagerly import rich Empty System");
  assert.ok(!source.includes("@vpn/ui/loading"), entry+" must not eagerly import structural Loading System");
}
const barrel = await readFile(join(root,"packages/ui/src/index.tsx"),"utf8");
assert.ok(!barrel.includes('from "./empty-state"'), "Rich Empty System must remain outside the eager barrel");
assert.ok(!barrel.includes('from "./loading"'), "Structural Loading System must remain outside the eager barrel");
const totals = {};
for (const {counts} of files) for (const [tag,count] of Object.entries(counts)) totals[tag] = (totals[tag] ?? 0) + count;
const report = { scope: "literal JSX tags in non-test TS/TSX; raw and implicit sites are review inventory, not automatic defects", files: files.length, totals, sources: files, rawControls, implicitLabels };
console.log("MZT field/state inventory:", files.length, "source files;", JSON.stringify(totals));
console.log("Raw controls:", JSON.stringify(rawControls));
console.log("Implicit label review:", JSON.stringify(implicitLabels));
if (process.argv[2]) await writeFile(process.argv[2], JSON.stringify(report,null,2)+"\n");
