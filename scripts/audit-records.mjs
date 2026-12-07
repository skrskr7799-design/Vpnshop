// Focused source invariants, not an AST or rendered-layout proof.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const read = path => readFile(new URL("../"+path, import.meta.url), "utf8");
const [css,tokens,records,connection,profile,admin] = await Promise.all([
  "packages/ui/src/records.css","packages/ui/src/record-tokens.css","packages/ui/src/records.tsx",
  "apps/web/src/features/account/ConnectionPage.tsx","apps/web/src/features/auth/pages/SecurityPage.tsx","apps/admin/src/views.tsx"
].map(read));
assert.doesNotMatch(css, /#[\da-f]{3,8}\b|\b(?:rgb|hsl)a?\(/i, "Use shared record tokens rather than local colors");
for(const name of ["outline","matte-surface","matte-ink","matte-outline"]) {
  assert.ok(tokens.includes("--mzt-record-"+name+":"),"Missing shared record token "+name);
  assert.ok(css.includes("var(--mzt-record-"+name+")"),"Unused record token "+name);
}
assert.ok(records.includes("StatusCode<typeof deviceObservationStatus>") && records.includes("registry={deviceObservationStatus}"),"Device observation must use centralized status");
assert.ok(connection.includes('status={devices.isError ? "STALE" : "REGISTERED"}'),"Client device observation mapping changed; review semantic meaning");
for(const [path,source] of [["client profile",profile],["admin records",admin]]) {
  assert.ok(source.includes('from "@vpn/ui/records"') && source.includes('import "@vpn/ui/records/style.css"'),path+" must use shared record primitives");
}
assert.ok(admin.includes("<RecordReference value={value}") && profile.includes("<Identity "), "Integrated shared components");
console.log("MZT record guard: shared tokens, typed status, client/admin imports and integration verified");
