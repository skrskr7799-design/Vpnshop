import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { scanErrorSites, registryCodes, compareCoverage } from "./audit-scanner.mjs";
import { classifyAudit } from "./audit-classification.mjs";

const root = fileURLToPath(new URL("../../../../", import.meta.url));
const baseline = "e6af8c975895c7c360d3e6a2a6be7371bab24dd5";
const dirs = ["apps/api/src", "apps/web/src", "apps/admin/src"];
const eligible = path => /\.(ts|tsx)$/.test(path) && !/(?:\.test\.|\.spec\.|\.fixtures\.|\.testing\.|\.test-helpers\.|integration-fixture|\/(?:test|tests|fixtures)\/|\.d\.ts$)/.test(path);
const git = args => execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
const currentPaths = dirs.flatMap(dir => readdirSync(resolve(root, dir), { recursive: true }).map(name => dir + "/" + name)).filter(eligible).sort();
const oldPaths = git(["ls-tree", "-r", "--name-only", baseline, "--", ...dirs]).trim().split("\n").filter(eligible).sort();
const currentRead = path => readFileSync(resolve(root, path), "utf8");
const baselineRead = path => git(["show", baseline + ":" + path]);
function catalog(read) {
  return Object.fromEntries(["auth","account","admin"].map(domain => {
    const path = "packages/shared/src/errors/" + domain + ".ts";
    return [domain, registryCodes(path, read(path), domain + "Errors")];
  }));
}
function scan(paths, read) { return paths.flatMap(path => scanErrorSites(path, read(path))); }
const current = scan(currentPaths, currentRead);
const old = scan(oldPaths, baselineRead);
const registry = catalog(currentRead);
const priorRegistry = catalog(baselineRead);
const known = new Set(Object.values(registry).flat());
const oldKnown = new Set(Object.values(priorRegistry).flat());
const result = compareCoverage(current, old, known, oldKnown);
const classification = classifyAudit(result.gaps, result.dynamic);
const report = {
  baseline,
  files: currentPaths.length,
  literalSites: current.filter(site => site.code !== null).length,
  literalCodes: [...new Set(current.flatMap(site => site.code ? [site.code] : []))].sort(),
  registryCounts: Object.fromEntries(Object.entries(registry).map(([domain, codes]) => [domain,codes.length])),
  uniqueRegistryCodes: known.size,
  ...result,
  ...classification,
};
const destination = process.argv[2];
if (!destination) throw new Error("Pass a report output path");
mkdirSync(dirname(resolve(destination)), { recursive: true });
writeFileSync(destination, JSON.stringify(report, null, 2) + "\n");
console.log("MZT error audit: " + JSON.stringify({files: report.files, literalSites: report.literalSites, literalCodes: report.literalCodes.length, inheritedOrNewGaps: report.gaps.length, newGaps: report.newGaps.length, dynamicSites: report.dynamic.length}));
for (const gap of result.gaps) console.log("Unregistered literal site: " + gap.path + ":" + gap.line + " " + gap.kind + " " + gap.code);
for (const site of result.dynamic) console.log("Unresolved dynamic site: " + site.path + ":" + site.line + " " + site.kind);
for (const gap of result.newGaps) console.error("New unregistered error: " + gap.path + ":" + gap.line + " " + gap.kind + " " + gap.code);
console.log("MZT error classification: " + JSON.stringify({ excluded: classification.excluded.length, unclassified: classification.unclassified.length, unclassifiedDynamic: classification.unclassifiedDynamic.length }));
for (const site of [...classification.unclassified, ...classification.unclassifiedDynamic]) console.error("Unclassified error site: " + site.path + ":" + site.line + " " + site.kind + " " + (site.code ?? "dynamic"));
if (result.newGaps.length || classification.unclassified.length || classification.unclassifiedDynamic.length) process.exitCode = 1;
