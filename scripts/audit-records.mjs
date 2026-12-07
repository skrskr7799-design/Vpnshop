// Focused source invariants, not an AST or rendered-layout proof.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const read = path => readFile(new URL("../"+path, import.meta.url), "utf8");
const [css,tokens,records,connection,profile,admin,foundation,commerce,webSmoke,adminSmoke,visualQa] = await Promise.all([
  "packages/ui/src/records.css","packages/ui/src/record-tokens.css","packages/ui/src/records.tsx",
  "apps/web/src/features/account/ConnectionPage.tsx","apps/web/src/features/auth/pages/SecurityPage.tsx","apps/admin/src/views.tsx","packages/ui/src/style.css","apps/web/src/features/account/CommercePages.tsx",
  "apps/web/scripts/account-browser-smoke.mjs","apps/admin/scripts/admin-browser-smoke.mjs","scripts/visual-qa.mjs"
].map(read));
assert.doesNotMatch(css, /#[\da-f]{3,8}\b|\b(?:rgb|hsl)a?\(/i, "Use shared record tokens rather than local colors");
assert.doesNotMatch(tokens, /#[\da-f]{3,8}\b|\b(?:rgb|hsl)a?\(/i, "Record roles must reuse Foundation colors");
const aliases = {"outline":"--mz-line","matte-surface":"--mz-soft-rail","matte-ink":"--mz-violet","matte-outline":"--mz-line"};
for(const [name,token] of Object.entries(aliases)) {
  assert.ok(foundation.includes(token+":"),"Missing Foundation token "+token);
  assert.ok(tokens.includes("--mzt-record-"+name+": var("+token+");"),"Missing Foundation alias "+name);
  assert.ok(css.includes("var(--mzt-record-"+name+")"),"Unused record token "+name);
}
assert.ok(records.includes("StatusCode<typeof deviceObservationStatus>") && records.includes("registry={deviceObservationStatus}"),"Device observation must use centralized status");
assert.ok(connection.includes('status={devices.isError ? "STALE" : "REGISTERED"}'),"Client device observation mapping changed; review semantic meaning");
for(const [path,source] of [["client profile",profile],["admin records",admin]]) {
  assert.ok(source.includes('from "@vpn/ui/records"') && source.includes('import "@vpn/ui/records/style.css"'),path+" must use shared record primitives");
}
assert.ok(admin.includes("<RecordReference value={value}") && profile.includes("<Identity "), "Integrated shared components");
assert.ok(commerce.includes("<RecordCard density=\"balanced\"") && commerce.includes("<RecordList>"),"Order history must use shared Record & Density");
assert.ok(records.includes('export type RecordDensity = "compact" | "balanced" | "detailed"'),"Approved contextual densities");
assert.ok(commerce.includes("<RecordFacts divided") && admin.includes('<RecordFacts className="facts"'), "Both applications must use shared Facts");
assert.ok(records.includes("export function RecordFacts(") && !commerce.includes('<dl className="mzt-record-facts"') && !admin.includes('<dl className="facts"'),"No duplicate Facts markup in migrated adapters");
for(const [name,source] of [["web smoke",webSmoke],["admin smoke",adminSmoke],["visual QA",visualQa]]) {
  assert.doesNotMatch(source, /\.mzt-record-facts\b/, name+" references retired client Facts selector");
}
assert.ok(webSmoke.includes('document.querySelector("dl.mz-record-facts")'),"Payment independence smoke must target shared Facts");
assert.doesNotMatch(webSmoke, /await click\("Детали заказа"\)/, "Native disclosure must not use the button/link-only click helper");
assert.ok(webSmoke.includes('.mz-record-details > details > summary') && webSmoke.includes('.mz-record-details > details[open]'), "Order facts smoke must exercise native disclosure");
console.log("MZT record guard: shared tokens, typed status, client/admin imports, Record, Density, Facts & smoke selectors verified");
