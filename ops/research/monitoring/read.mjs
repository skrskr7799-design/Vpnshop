// Read only numeric time series after sampling. Do not retain arbitrary labels.
import { readFile, statfs } from "node:fs/promises";
import { X509Certificate } from "node:crypto";
import assert from "node:assert/strict";

async function query(path) {
  const response = await fetch("http://prometheus:9090/api/v1/" + path, { signal: AbortSignal.timeout(10000) });
  assert(response.ok);
  return (await response.json()).data;
}
const report = {};
for (const metric of ["scrape_duration_seconds", "scrape_samples_scraped", "up", "mzt_postgres_up", "mzt_queue_depth"]) {
  const { result } = await query("query?query=" + encodeURIComponent(metric + "[17m]"));
  report[metric] = Object.fromEntries(result.map(({metric, values}) => [metric.job, values]));
}
report.series = (await query("status/tsdb")).headStats.numSeries;
report.groups = (await query("rules")).groups.map(g => ({
  rules: g.rules.length, seconds: g.evaluationTime, errors: g.rules.filter(r => r.health !== "ok").length,
}));

// Isolated wall and process CPU samples in the same image with the same mounts.
const root = "/state/proofs";
for (const [operation, run] of Object.entries({
  statfs: () => statfs(root),
  proofs: async () => {
    for (const proof of ["physical_epoch","logical_epoch","restore_epoch"]) {
      await readFile(root + "/" + proof, "utf8").catch(() => "");
    }
  },
  certRead: async () => Promise.all(["public","admin"].map(key => readFile("/run/secrets/" + key + "_cert"))),
  certReadAndParse: async () => Promise.all(["public","admin"].map(async key =>
    new X509Certificate(await readFile("/run/secrets/" + key + "_cert")).validToDate.getTime())),
})) {
  report[operation] = [];
  for (let i = 0; i < 101; i++) {
    const start = performance.now();
    const cpu = process.cpuUsage();
    await run();
    const elapsed = process.cpuUsage(cpu);
    report[operation].push([performance.now() - start, (elapsed.user + elapsed.system) / 1000]);
  }
}
console.log(JSON.stringify(report));
