import { stripVTControlCharacters } from "node:util";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";

const report = JSON.parse(readFileSync(process.argv[2], "utf8"));
const files = readdirSync("src", { recursive: true }).filter(name => name.endsWith(".int.test.ts"));
const safeSummary = value => stripVTControlCharacters(value)
  .replace(/postgres(?:ql)?:\/\/[^\s]+/g, "[database URL]")
  .replace(/[%\r\n]+/g, " ").slice(0, 320);
for (const result of report.testResults) {
  const failures = result.assertionResults.filter(test => test.status === "failed");
  if (!process.env.GITHUB_ACTIONS) continue;
  for (const test of failures) {
    const summary = safeSummary((test.failureMessages ?? []).join(" "));
    console.error(`::error file=${result.name}::Integration assertion failed: ${test.fullName}. ${summary}`);
  }
  if (!failures.length && result.status === "failed") {
    const summary = safeSummary(result.message || "Fixture setup, teardown or suite execution failed.");
    console.error(`::error file=${result.name}::Integration suite failed: ${summary}`);
  }
}
if (!report.success && process.env.GITHUB_ACTIONS) {
  console.error(`::error::PostgreSQL integration report has ${report.numFailedTestSuites} failing suites and ${report.numFailedTests} failing tests.`);
}
if (!files.length || !report.success) throw new Error("No successful integration suite");
for (const file of files) {
  const suite = report.testResults.find(result => result.name === resolve("src", file));
  if (!suite?.assertionResults.length || suite.assertionResults.some(test => test.status !== "passed")) {
    throw new Error(`Missing, skipped or unsuccessful integration tests in ${file}`);
  }
}
console.log(`PostgreSQL integration: ${files.length} files, ${report.numPassedTests} passed`);
