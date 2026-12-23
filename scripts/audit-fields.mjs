// Lexical inventory: literal JSX sites, not rendered counts or an AST/accessibility proof.
import assert from "node:assert/strict";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../", import.meta.url));
const tags = /<(input|select|textarea|Input|Select|Textarea|Field|PasswordField|PasswordInput|FormField|LivingInput|PrecisionInput|Checkbox|Switch|MessageComposer|EmptyState|SemanticEmptyState|Skeleton|LoadingIndicator|ErrorState|PageStatus|Spinner|LoadState|RequestState|QuietLoad|StructuralSkeleton|LivingRefresh)\b/g;
const files = [], rawControls = [], implicitLabels = [], motionSites = [];
async function scan(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const absolute = join(dir, entry.name);
    if (entry.isDirectory()) { await scan(absolute); continue; }
    if (!/\.tsx?$/.test(entry.name) || /\.(test|spec)\./.test(entry.name)) continue;
    const path = relative(root, absolute).replaceAll("\\", "/");
    const source = await readFile(absolute, "utf8"), counts = {};
    const motion = [...source.matchAll(/\b(requestAnimationFrame|cancelAnimationFrame|runMotionFrames|observeMotionPreference|motionPreference)\s*\(/g)].map(m=>m[1]);
    if(motion.length)motionSites.push({path,counts:Object.fromEntries([...new Set(motion)].map(key=>[key,motion.filter(v=>v===key).length]))});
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
  assert.ok(source.includes('import "@vpn/ui/motion/style.css";'), entry+" must load shared motion contract");
  assert.ok(!source.includes("@vpn/ui/empty"), entry+" must not eagerly import rich Empty System");
  assert.ok(!source.includes("@vpn/ui/loading"), entry+" must not eagerly import structural Loading System");
}
const barrel = await readFile(join(root,"packages/ui/src/index.tsx"),"utf8");
assert.ok(!barrel.includes('from "./empty-state"'), "Rich Empty System must remain outside the eager barrel");
assert.ok(!barrel.includes('from "./loading"'), "Structural Loading System must remain outside the eager barrel");
// FA-02: enforce FE token consumers and explicit form scope without changing protected sources.
const motion = await readFile(join(root,"packages/ui/src/motion.css"),"utf8");
const baseStyle = await readFile(join(root,"packages/ui/src/style.css"),"utf8");
assert.match(motion,/--mz-motion-metrics:\s*900ms/);
assert.match(motion,/--mz-motion-spatial:\s*500ms/);
assert.match(motion,/--mz-motion-switch-slide:\s*350ms/);
assert.match(motion,/--mz-motion-switch-press:\s*150ms/);
assert.match(motion,/--mz-motion-switch-capsule:\s*400ms/);
assert.match(baseStyle,/--mz-motion-slide:\s*280ms/);
for (const [file, rule] of [
  ["loading.css", /animation:\s*mz-local-wait var\(--mz-motion-local-wait\) ease-in-out var\(--mz-motion-local-cycles\)/],
  ["opening.css", /animation:\s*mz-opening-morph var\(--mz-motion-opening\) var\(--mz-motion-opening-ease\) var\(--mz-motion-opening-cycles\)/],
  ["genesis-focus.css", /animation:\s*mz-genesis-focus-turn var\(--mz-motion-genesis\) linear var\(--mz-motion-genesis-cycles\)/],
]) assert.match(await readFile(join(root,"packages/ui/src",file),"utf8"),rule);
const genesis = await readFile(join(root,"packages/ui/src/genesis-focus.css"),"utf8");
assert.ok(genesis.includes('form[data-mzt-focus="genesis"]'));
assert.doesNotMatch(genesis,/\.auth-form|\.admin-signin/,"Shared focus CSS must not depend on app classes");
const genesisForms = [];
for (const {path} of files) {
  if (!path.startsWith("apps/")) continue;
  const source = await readFile(join(root,path),"utf8");
  if (source.includes('data-mzt-focus="genesis"')) genesisForms.push(path);
}
assert.deepEqual(genesisForms.sort(), ["apps/admin/src/session.tsx","apps/web/src/features/auth/NameSelection.tsx","apps/web/src/features/auth/pages/ActivationPage.tsx","apps/web/src/features/auth/pages/ForgotPasswordPage.tsx","apps/web/src/features/auth/pages/LoginPage.tsx","apps/web/src/features/auth/pages/RegisterPage.tsx","apps/web/src/features/auth/pages/ResetPasswordPage.tsx"], "Genesis form opt-in scope requires deliberate review");
const metrics = await readFile(join(root,"packages/ui/src/living-metrics.tsx"),"utf8");
assert.ok(metrics.includes("metricMotionDuration(node)") && metrics.includes("motionPreference()"));
console.log("FA-02 shared motion consumers and explicit Genesis scope verified");
// FA-04: migrated bounded animations must not recreate their own RAF lifecycle.
// Other motion sites are an inventory, not an automatic defect: scroll and
// interaction-specific paint scheduling may legitimately remain local.
const boundedConsumers = [
  "packages/ui/src/living-metrics.tsx",
  "apps/web/src/features/account/ContextualControls.tsx",
  "apps/admin/src/center/study-motion.ts",
  "apps/admin/src/center/History.tsx",
];
for(const path of boundedConsumers) {
  const source=await readFile(join(root,path),"utf8");
  assert.match(source,/\brunMotionFrames\s*\(/,path+": use shared bounded lifecycle");
  assert.doesNotMatch(source,/\b(?:requestAnimationFrame|cancelAnimationFrame)\s*\(/,path+": do not reintroduce local RAF ownership");
}
const spatial=await readFile(join(root,"apps/web/src/features/account/SpatialOrders.tsx"),"utf8");
assert.match(spatial,/\bobserveMotionPreference\s*\(/);
assert.doesNotMatch(spatial,/new MutationObserver\s*\(/);
assert.match(motion,/--mz-motion-opening-ease:\s*var\(--mz-motion-claude-spring\)/);
assert.match(motion,/--mz-motion-action-color:\s*300ms/);
assert.match(motion,/--mz-motion-action-label:\s*200ms/);
assert.match(motion,/--mz-motion-action-spinner:\s*700ms/);
motionSites.sort((a,b)=>a.path.localeCompare(b.path));
console.log("FA-04 motion ownership:",JSON.stringify(motionSites));
const totals = {};
for (const {counts} of files) for (const [tag,count] of Object.entries(counts)) totals[tag] = (totals[tag] ?? 0) + count;
const report = { scope: "literal JSX tags in non-test TS/TSX; raw and implicit sites are review inventory, not automatic defects", files: files.length, totals, sources: files, rawControls, implicitLabels, motionSites };
console.log("MZT field/state inventory:", files.length, "source files;", JSON.stringify(totals));
console.log("Raw controls:", JSON.stringify(rawControls));
console.log("Implicit label review:", JSON.stringify(implicitLabels));
if (process.argv[2]) await writeFile(process.argv[2], JSON.stringify(report,null,2)+"\n");
