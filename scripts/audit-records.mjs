// Focused source invariants, not an AST or rendered-layout proof.
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
const read = path => readFile(new URL("../"+path, import.meta.url), "utf8");
const [css,tokens,records,connection,profile,admin,foundation,commerce,webSmoke,adminSmoke,visualQa,support,notices,workspace,actions] = await Promise.all([
  "packages/ui/src/records.css","packages/ui/src/record-tokens.css","packages/ui/src/records.tsx",
  "apps/web/src/features/account/ConnectionPage.tsx","apps/web/src/features/auth/pages/SecurityPage.tsx","apps/admin/src/views.tsx","packages/ui/src/style.css","apps/web/src/features/account/CommercePages.tsx",
  "apps/web/scripts/account-browser-smoke.mjs","apps/admin/scripts/admin-browser-smoke.mjs","scripts/visual-qa.mjs","apps/web/src/features/account/SupportPages.tsx","apps/web/src/features/account/NoticesPage.tsx","apps/admin/src/AdminWorkspace.tsx","apps/admin/src/actions.tsx"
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
assert.ok(commerce.includes('<PageList<OwnerPeriod> path="/me/subscription/periods" records') && commerce.includes('registry={subscriptionPeriodContext}'),"Subscription period must use shared Record and semantic context");
assert.ok(profile.includes("<SessionRecord") && profile.includes("sessionRecordIdentity(device.client)") && profile.includes("initiallyOpen") && profile.includes('registry={sessionContext}'),"Client session composition and current context must be shared");
assert.doesNotMatch(support,/\.slice\(0, 8\)/,"Support references must use shared shortReference");
assert.ok(support.includes("shortReference(ticket.id)"),"Support reference integration");
assert.ok(commerce.includes('<RecordFacts density="balanced" items={[') && !commerce.includes('<dl className="mzt-detail"'),"Checkout must use shared Facts");
assert.ok(notices.includes('<PageList<Notice> path="/me/notices" records') && notices.includes('registry={noticeReadState}') && notices.includes('<RecordCard'),"Notices must use shared Record and status");
assert.doesNotMatch(webSmoke,/main \.mzt-panel-heading time/,"Notification smoke must target migrated reference");
assert.ok(workspace.includes('<Identity appearance="signature" embedded') && workspace.includes('heading={<PageHeader title={name}'),"Admin client header uses shared Identity and preserves PageHeader");
assert.ok(connection.includes('deviceRecordIcon(item.platform)') && actions.includes('deviceRecordIcon(device.platform)') && !connection.includes('function deviceIcon('),"Both apps share platform glyph selection");
// RF-03C: check the actual device adapter, including parent-read freshness.
const deviceAdapter=actions.slice(actions.indexOf("function PanelDeviceActions("),actions.indexOf("function subscriptionChangeContext("));
assert.ok(deviceAdapter.startsWith("function PanelDeviceActions(") && deviceAdapter.includes("<DeviceRecord"),"Admin device adapter retains shared record");
assert.ok(actions.includes('parentUnavailable={unavailable}') && deviceAdapter.includes('const unavailable = parentUnavailable || query.isError;'),"Device freshness includes both connection and device reads");
assert.ok(deviceAdapter.includes('const data = readDenied(query) ? undefined : query.data;') && deviceAdapter.includes('{data && data.items.length > 0 && <RecordList>'),"Denied device data must not be rendered from cache");
assert.ok(deviceAdapter.includes('status={unavailable ? "STALE" : "REGISTERED"}'),"Device observation preserves stale status");
const unlinkAction=deviceAdapter.match(/action=\{!blocked && device\.selector \? <Action\s+([\s\S]*?)\/> : undefined\}/)?.[1];
assert.ok(unlinkAction,"Single-device unlink requires no blocking operation and a real selector");
for(const prop of ['readUnavailable={unavailable}','title="Отвязать устройство"','iconOnly','operation="user.panel_access.request"','permission="access:write"','target={row.id}','version={version}','payload={{ kind: "UNLINK_ONE", selector: device.selector }}']){
  assert.ok(unlinkAction.includes(prop),"Single-device unlink must preserve "+prop);
}
const commandSource=await read("apps/admin/src/commands.tsx");
assert.ok(commandSource.includes('if (sending.current || getSaved() || isBlocked() || readUnavailableRef.current) return;') &&
  commandSource.includes('(readUnavailableRef.current && !getSaved())') &&
  commandSource.includes('if (readUnavailableRef.current || !mounted.current || (scopeStore && isBlocked())) return;'),
  "Unavailable reads must block new commands and post-step-up dispatch without preventing identical-key recovery");
// CX-01B.1: keep the original read-availability checks above and independently
// enforce the revision gate at prepare, new execution and after proof.
const prepareSource=commandSource.slice(commandSource.indexOf("  function prepare("),commandSource.indexOf("  async function execute("));
const executeSource=commandSource.slice(commandSource.indexOf("  async function execute("),commandSource.indexOf("  function closePreview("));
assert.ok(prepareSource.includes("if (submitDisabled || draftRevisionStaleRef.current || (segmentMorph && segmentSaved)) return;") &&
  prepareSource.indexOf("if (submitDisabled || draftRevisionStaleRef.current") < prepareSource.indexOf("const values = new FormData"),
  "A stale draft cannot prepare a new command");
assert.ok(executeSource.includes("if (draftRevisionStaleRef.current && !getSaved()) return;") &&
  executeSource.indexOf("if (draftRevisionStaleRef.current && !getSaved()) return;") < executeSource.indexOf("sending.current = true"),
  "Revision drift blocks fresh execution, not same-key recovery");
const postProof=executeSource.indexOf("if (draftRevisionStaleRef.current) return;");
assert.ok(executeSource.includes('await api<{ confirmationId: string }>("/auth/step-up"') &&
  postProof > executeSource.indexOf('await api<{ confirmationId: string }>("/auth/step-up"') &&
  postProof < executeSource.indexOf("attempt = { targetId, key: crypto.randomUUID(), envelope: { ...envelope, confirmationId } };"),
  "Recheck draft revision after step-up before allocating a fresh attempt");
assert.ok(commandSource.includes("draftRevisionStaleRef.current=draftRevisionStale") &&
  (actions.match(/version=\{editor\.draftRevision\}/g)??[]).length===2 &&
  (actions.match(/draftRevisionStale=\{editor\.revisionStale\}/g)??[]).length===2,
  "Publication and schedule must bind the original draft revision and latest observed conflict");
assert.ok(workspace.includes('role={valueText(row.role)} status={<StatusView presentation={lookupStatus(staffStatus, row.status, "admin")}/>}') && workspace.includes('<StaffProfile row={row} />'),"Staff Identity must use actual role and semantic status");
assert.ok(admin.includes("<SessionRecord") && admin.includes("sessionRecordIdentity(client)") && admin.includes('lookupStatus(sessionContext, "CURRENT", "admin")') && admin.includes("lookupStatus(sessionState, state"),"Admin session context and state must use shared composition");
assert.ok(records.includes("export function SessionRecord(") && records.includes('<Disclosure variant="row" className="mz-session-detail"') && records.includes('<RecordFacts density="compact" className="mz-session-facts" items={facts}/>'),"Shared session record must compose native Disclosure and RecordFacts");
for(const [name,source] of [["client profile",profile],["admin records",admin]]) assert.doesNotMatch(source,/className="(?:mzt-device-card|admin-session-card|admin-session-heading|mzt-device-heading)"/,name+": no local session record markup");
assert.ok(admin.includes('state === "ACTIVE" && typeof network?.prefix === "string" && network.prefix ?') && admin.includes('action={state === "ACTIVE" && !row.revokedAt ? action?.(row) : undefined}'),"Session privacy and action availability must remain independent of presentation");
for(const [name,source] of [["workspace",workspace],["actions",actions],["views",admin]])assert.doesNotMatch(source,/\.slice\(0, 8\)/,name+" must use shared shortReference");
assert.ok((workspace.match(/<RecordFacts density="balanced" className="admin-service-facts"/g)??[]).length===2,"Service configuration facts must use shared structure");
assert.ok((actions.match(/<RecordFacts density="balanced" className="admin-settings-facts"/g)??[]).length===3,"Settings facts must use shared structure");
assert.doesNotMatch(workspace,/<dl\b/,"Workspace must use shared Facts");
assert.doesNotMatch(actions,/<dl\b/,"Settings/actions must use shared Facts");
const remainingAdminFacts=[...admin.matchAll(/<dl className="([^"]+)"/g)].map(match=>match[1]);
assert.deepEqual(remainingAdminFacts,["admin-support-primary","admin-support-facts"],"Only owner-approved support composition retains local description lists");
// Owner-protected capsule: approved E2 (906786d) source, independently compared with F1.
// RF-04 A01 T01–T07: only icon component type/render slots and seven contextual glyph references updated.
// RF-04 checkpoint: S05 overflow and S12 selected check glyphs only.
// RF-04B settings category slice: four glyph slots and component type only.
const capsuleUI=await read("packages/ui/src/index.tsx");
function protectedSlice(source,start,end) {
  const a=source.indexOf(start),b=source.indexOf(end,a+start.length);
  assert.ok(a>=0&&b>a,"Protected capsule boundary missing: "+start);
  return source.slice(a,b);
}
const capsuleSections=[
  protectedSlice(capsuleUI,"type TabItem =","export function statusTone("),
  protectedSlice(workspace,"const customerTabs:","function UserDetails()"),
  protectedSlice(workspace,"  const tabs = customerTabs.filter",'  return <article className="admin-customer">'),
  workspace.split("\n").find(line=>line.includes('<Tabs capsule label="Разделы карточки пользователя"')),
  protectedSlice(actions,"  const categories: { value: string; label: string; icon: ComponentType<{ size?: number }> }[] = [",'      {category === "identity"'),
];
// CWA-03E: owner-approved SectionCapsule overflow Dialog -> BottomSheet tags only.
// FE-02: owner-approved full-width and touch preview/commit; other protected slices unchanged.
const capsuleExpected=[{"length":9275,"hash":"7ebfecdb20c7af46"},{"length":614,"hash":"8e39aca9a6fe655d"},{"length":416,"hash":"1a54a7577bd7f844"},{"length":99,"hash":"ee45abb3c6417725"},{"length":639,"hash":"14d866af46e411b3"}];
for(const [i,source] of capsuleSections.entries()){
  assert.ok(source,"Protected capsule source missing");
  let hash=14695981039346656037n;
  for(let j=0;j<source.length;j++)hash=BigInt.asUintN(64,(hash^BigInt(source.charCodeAt(j)))*1099511628211n);
  assert.deepEqual({length:source.length,hash:hash.toString(16)},capsuleExpected[i],"Protected capsule implementation/configuration changed; owner approval required (section "+i+")");
}
// Foundation CSS including capsule styles already has an exact blob guard in audit-format.
assert.ok(admin.includes("export function SupportTicketRecord(") && admin.includes('<RecordCard density="compact" reference={<TicketReference') && admin.includes('<Identity className="admin-ticket-customer"') && workspace.includes('<SupportTicketRecord ticket={ticket}'), "Main and nested ticket queues share the approved Record and Identity primitives");
assert.ok(admin.includes('id={"compact-row-" + ticket.id}') && admin.includes('document.getElementById("compact-row-" + state.focusRow)'), "Responsive ticket queue keeps focus restoration");
const staffPasskeys=await read("apps/admin/src/StaffPasskeys.tsx");
assert.ok(staffPasskeys.includes('<RecordCard density="compact"') && staffPasskeys.includes('<RecordFacts density="compact"') && staffPasskeys.includes('<SecuritySymbol kind="passkey"'), "Staff passkey records use shared cards, facts and biometric symbol");
// CX-03A: the existing progress projection moved into a shared admin adapter.
const [operationProgress,operationCenter,audiences,operationIsland]=await Promise.all([
  "apps/admin/src/OperationProgress.tsx","apps/admin/src/OperationCenter.tsx","apps/admin/src/Audiences.tsx","apps/admin/src/OperationIsland.tsx"
].map(read));
assert.ok(operationProgress.includes('import { ProcessingProgress, processingFraction } from "@vpn/ui/progress"') &&
  operationProgress.includes('<ProcessingProgress label="Прогресс сверки"') &&
  operationProgress.includes('<ProcessingProgress label="Обработка получателей"'),"Both operation projections use shared processing progress");
assert.ok(workspace.includes('import { InventoryScanProgress } from "./OperationProgress"') &&
  workspace.includes('<InventoryScanProgress row={current} showStatus/>') &&
  workspace.includes('<InventoryScanProgress row={row}/>') &&
  workspace.includes('<OperationCenter/>'),"Inventory current/history and Services use shared operation adapters");
assert.ok(operationCenter.includes('import { InventoryScanProgress, CampaignProcessingProgress } from "./OperationProgress"') &&
  operationCenter.includes('<InventoryScanProgress row={row} showStatus/>') &&
  operationCenter.includes('<CampaignProcessingProgress row={query.data}/>') &&
  audiences.includes('import { CampaignProcessingProgress } from "./OperationProgress"') &&
  audiences.includes('<CampaignProcessingProgress row={query.data}/>'),"Operation center and original campaign results reuse the same projections");
assert.ok(workspace.includes("<OperationIsland/>") && operationIsland.includes("<InventoryScanProgress row={row} showStatus/>") && operationIsland.includes("<CampaignProcessingProgress row={data}/>"),"Route-persistent island reuses the same operation projections");
for(const [name,source] of [["workspace",workspace],["operation progress",operationProgress],["operation center",operationCenter],["audiences",audiences],["operation island",operationIsland]]) {
  assert.doesNotMatch(source,/<progress\b/,name+": no independent native progress implementation");
}
assert.ok(admin.includes('recordCards={compactRecords}') && admin.includes('!["/users", "/staff", "/plans", "/support/cases", "/audit"].includes(path)'), "Ordinary List records use shared compact geometry without overriding specialized records");
const findingRecords=workspace.slice(workspace.indexOf("function InventoryFindingRecords("),workspace.indexOf("\nfunction Inventory()",workspace.indexOf("function InventoryFindingRecords(")));
assert.ok(findingRecords.includes("<RecordCard")&&findingRecords.includes("<RecordList")&&findingRecords.includes("<Facts")&&findingRecords.includes('useCan("bindings:write") && actionsAvailable')&&findingRecords.includes('row.adoptionAvailable === true')&&findingRecords.includes('preview?.resolvable === true'),"Inventory finding record-local server eligibility and read gate");
assert.ok(findingRecords.includes('target={row.id} version={0} payload={{ approval: preview.approval }}')&&findingRecords.includes('key={preview.approval}')&&findingRecords.includes('<AdoptionImpact preview={preview}/>')&&workspace.includes('renderRows={(rows, actionsAvailable) => <InventoryFindingRecords'),"Finding confirmation preserves exact target/token and invalidates old preview");
assert.ok(workspace.includes('<ImpactPreview appearance="flow"')&&!workspace.includes('className="admin-diagnostic-actions"'),"Inventory uses shared impact and record-local actions");
for(const name of ["StaffInvitationRecords","StaffRecoveryRecords","RegistrationRecords"]) {
  const start=workspace.indexOf("function "+name+"("),end=workspace.indexOf("\nfunction ",start+1);
  assert.ok(start>=0&&end>start,"Staff record adapter exists: "+name);
  const source=workspace.slice(start,end);
  assert.ok(source.includes("<RecordList")&&source.includes("<RecordCard")&&source.includes("<Facts")&&source.includes(name==="RegistrationRecords"?'useCan("users:write") && actionsAvailable':'useCan("staff:write") && actionsAvailable'),"Staff record composition and action gate: "+name);
}
assert.ok(admin.includes("renderRows(data.items, !query.isError && !staleList && data.enabled !== false)"),"Custom list records receive read availability from List");
const managedStart=workspace.indexOf("function ManagedKeyRecords("),managedEnd=workspace.indexOf("\nfunction ManagedStaffKeyRecords(",managedStart);
const managed=workspace.slice(managedStart,managedEnd);
assert.ok(managedStart>=0&&managedEnd>managedStart&&managed.includes("<RecordList")&&managed.includes("<RecordCard")&&managed.includes("<Facts")&&managed.includes('<SecuritySymbol kind="passkey"'),"Managed keys share one presentation");
assert.equal([...workspace.matchAll(/<ManagedKeyRecords\b/g)].length,2,"Staff and customer key adapters reuse managed records");
assert.equal([...workspace.matchAll(/<SessionCards rows=\{rows\} action=\{actionsAvailable \? row =>/g)].length,3,"Own, customer and staff session actions respect list read availability");
console.log("MZT record guard: shared records, protected device command and five capsule source sections and admin Facts coverage verified");

// Final MF-04 coverage inventory: lexical, not a semantic or dead-CSS proof.
const coverage=[];
let scanned=0;
async function scanRecords(dir) {
  for(const entry of await readdir(new URL("../"+dir+"/",import.meta.url),{withFileTypes:true})) {
    const path=dir+"/"+entry.name;
    if(entry.isDirectory()){await scanRecords(path);continue;}
    if(!/\.tsx?$/.test(entry.name)||/\.(test|spec)\./.test(entry.name))continue;
    const source=await read(path);
    scanned++;
    const localFacts=[...source.matchAll(/<dl\b[^>]*>/g)].map(m=>m[0]);
    if(localFacts.length)coverage.push({path,localFacts});
    const shortSites=source.split("\n").filter(line=>/\.slice\(0,\s*8\)|\.substring\(0,\s*8\)/.test(line));
    if(shortSites.length)console.log("MF-04 review short-prefix site:",path,shortSites.length);
  }
}
await scanRecords("apps/admin/src");
await scanRecords("apps/web/src");
console.log("MF-04 coverage:",scanned,"application source files;",JSON.stringify(coverage));
assert.deepEqual(coverage,[{path:"apps/admin/src/views.tsx",localFacts:['<dl className="admin-support-primary">','<dl className="admin-support-facts">']}],"Unexpected local facts markup outside protected support");

// Auth capsule source is also owner-protected; auth CSS is intentionally not
// blanket-frozen because MF-05 will need unrelated field/loading styles.
// RF-04 K08/K09: original login glyph retained; only registration slot replaced.
const authCapsule=await read("apps/web/src/components/AuthPage/AuthModeCapsule.tsx");
let authHash=14695981039346656037n;
for(let i=0;i<authCapsule.length;i++)authHash=BigInt.asUintN(64,(authHash^BigInt(authCapsule.charCodeAt(i)))*1099511628211n);
assert.deepEqual({length:authCapsule.length,hash:authHash.toString(16)},{"length":1547,"hash":"af3a0106f617cf7d"},"Protected auth capsule source changed");

// W04-02: refund approval belongs to an individual intent, retaining the protected command contract.
const refundStart=actions.indexOf("function Refunds("), refundEnd=actions.indexOf("\nexport function Invite(",refundStart);
const refundRecords=actions.slice(refundStart,refundEnd);
assert.ok(refundStart>=0&&refundEnd>refundStart&&refundRecords.includes("<RecordList")&&refundRecords.includes("<RecordCard")&&refundRecords.includes("refund.initiatorId !== actor")&&refundRecords.includes("retainWhileActive onActivityChange={approvalActivity[refund.id]}")&&refundRecords.includes("payload={{ refundId: refund.id }}"),"Refund records keep exact target and approval recovery");

// W04-03: one current offer presentation, individual action at its source and bulk separate.
assert.ok(admin.includes("offerAction?.(data.plan, offer, query.isError)")&&workspace.includes("<PlanOfferAction plan={plan} offer={offer} readUnavailable={readUnavailable}/>"),"Current offer actions receive exact row and stale state");
assert.ok(actions.includes('operation="plan.retire_offer" permission="plans:write" target={plan.id} version={String(plan.revision)} payload={{ offerId: offer.id }}')&&actions.includes('payload={{ publicationId: row.id }}')&&actions.includes("pending?.id === row.id"),"Retirement/cancellation preserve exact targets and pending eligibility");

// W05-02: history is a presentation of scan facts, not a second adoption controller.
const inventoryRecords=workspace.slice(workspace.indexOf("function InventoryRunRecords("),workspace.indexOf("\nfunction Inventory()",workspace.indexOf("function InventoryRunRecords(")));
assert.ok(inventoryRecords.includes("<RecordList")&&inventoryRecords.includes("<RecordCard")&&inventoryRecords.includes("<InventoryScanProgress")&&inventoryRecords.includes('useCan("bindings:write") && actionsAvailable')&&inventoryRecords.includes('row.adoptionAvailable === true')&&inventoryRecords.includes('Number(row.adoptionQueued) > 0'),"Inventory records retain server eligibility and read gate");
assert.ok(workspace.includes('renderRows={(rows, actionsAvailable) => <InventoryRunRecords')&&workspace.includes('readUnavailable={state.isError} title="Остановить сверку"'),"Inventory current and history respect read availability");

// W05-04: reuse the diagnostic allowlist and associate actions with the observed record.
assert.ok(admin.includes('serviceDiagnosticFacts(serviceKey, source?.data)')&&admin.includes('const sources = readDenied(status) ? [] : status.data?.services')&&admin.includes('serviceKey={source.key}'),"Dashboard service observations share reviewed projection and deny gate");
assert.ok(actions.includes('const observedAction = current ?? data?.actions[0]')&&actions.includes('data={observedAction}')&&actions.includes('payload={{ actionId: current.id }}'),"Panel access review represents the exact current operation");
assert.ok(workspace.includes('lookupStatus(fulfillmentJob,row.status,"admin")')&&workspace.includes('canRecheckJobRevision(row.revision, row.currentRevision)')&&workspace.includes('operation="job.requeue" permission="jobs:write" target={row.id} version={String(row.revision)}'),"Job record preserves revision-bound recheck");

// CWA-02: preserve row-local registration commands and keep informational warning outside the action rail.
const registrationRecords=workspace.slice(workspace.indexOf("function RegistrationRecords("),workspace.indexOf("\nfunction StaffRecoveryRecords("));
assert.ok(registrationRecords.includes('action={allowed ? <ActionRail')&&registrationRecords.includes('operation="user.registration.cancel"')&&registrationRecords.includes('target={row.id} version={String(row.version)}')&&!registrationRecords.includes('details={allowed'),"Registration commands occupy the shared record action zone");
