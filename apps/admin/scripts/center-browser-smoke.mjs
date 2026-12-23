// Isolated browser acceptance for the actual built lazy Operations Center.
// Synthetic aggregate fixtures only; no real customer, provider or private lab data.
import assert from "node:assert/strict";
import { once } from "node:events";
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { launchChromium } from "../../../scripts/smoke-chromium.mjs";

const dist = resolve(import.meta.dirname, "../dist");
const api = resolve(import.meta.dirname, "../../api");
const definitions = JSON.parse(execFileSync(join(api, "node_modules/.bin/tsx"), [
  "-e", 'import { registry } from "./src/modules/admin/routes/metrics.registry"; console.log(JSON.stringify([...registry.values()].map(({expression,...d})=>d)))',
], { cwd: api, encoding: "utf8" }));
const profile = await mkdtemp(join(tmpdir(), "mzt-center-"));
const cfg = { monitoring: true, smtp: true, panel: true };
const base = Math.floor(Date.now() / 1000 / 300) * 300;
assert.ok(base > 0 && base < 253402300799, "Fixture must use Unix seconds");
let snapshotReads = 0, queue = 30, role = "OWNER";
const requests = [];
const values = { jobs_ready: 30, access_due: 40, adoption_due: 20, mail_available: 15,
  campaign_pending: 25, postgres_connections: 39, postgres_max_connections: 60,
  database_bytes: 1879267352, disk_used_ratio: .6, public_p95: .073, admin_p95: .144 };
const mime = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://127.0.0.1");
  const json = (body, status = 200) => res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" }).end(JSON.stringify(body));
  if (url.pathname === "/api/me") return json({ sessionId: "fixture-" + role,
    user: { id: role, username: "fixture", role }, security: { policy: "required", enrolled: true, requiresTotp: true, version: 3 },
    permissions: ["ops:read", "dashboard:read"] });
  if (url.pathname === "/api/notifications") return json({ unreadCount: 0, items: [], nextCursor: null });
  if (url.pathname === "/api/auth/staff-passkeys/capability") return json({ enabled: false });
  if (url.pathname.startsWith("/api/operations/metrics/")) {
    const action = url.pathname.split("/").at(-1);
    requests.push(action);
    if (role !== "OWNER") return json({ error: { code: "FORBIDDEN" } }, 403);
    if (action === "capabilities") return json({ config: cfg, definitions, periods: [900,3600,21600,43200,86400] });
    if (action === "snapshot") {
      const at = base + ++snapshotReads * 30;
      return json({ at, config: cfg, values: definitions.map(d => ({
        id: d.id, value: d.id === "jobs_ready" ? queue : values[d.id] ?? (d.unit === "epoch" ? at : 1),
        observedAt: at, lastSuccess: at, status: "available",
      })) });
    }
    if (action === "history") {
      const events = url.searchParams.get("metric")?.endsWith("_events");
      const step = events ? 300 : 30;
      const points = Array.from({ length: events ? 13 : 121 }, (_, i) =>
        i % 11 === 0 ? null : i % 3 === 0 ? 0 : events ? i % 7 + 1 : .04 + i / 5000);
      return json({ status: "available", start: base - (points.length - 1) * step, step, points });
    }
    if (action === "pulse") return json({ result: Object.fromEntries(["public-api","admin-api","worker","postgres-operations"].map(id => [id, Array(30).fill(1)])) });
    if (action === "tiles") return json({ result: Object.fromEntries(["public_p95","admin_p95","jobs_ready","database_bytes"].map(id => [id, Array(12).fill(1)])) });
    return json({ error: { code: "NOT_FOUND" } }, 404);
  }
  if (url.pathname.startsWith("/api/")) return json({ error: { code: "NOT_FOUND" } }, 404);
  const file = url.pathname.startsWith("/assets/") ? resolve(dist, "." + url.pathname) : join(dist, "index.html");
  if (!file.startsWith(dist + "/")) return res.writeHead(404).end();
  try { res.writeHead(200, { "Content-Type": mime[extname(file)] ?? "application/octet-stream" }).end(await readFile(file)); }
  catch { res.writeHead(404).end(); }
});

let browser;
try {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = "http://127.0.0.1:" + server.address().port;
  browser = await launchChromium(profile);
  let seq = 0;
  const pending = new Map(), errors = [];
  browser.ws.addEventListener("message", ({data}) => {
    const m = JSON.parse(data);
    if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.text);
    const cb = pending.get(m.id);
    if (cb) { pending.delete(m.id); cb(m); }
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, m => m.error ? reject(Error(m.error.message)) : resolve(m.result));
    browser.ws.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async expression => {
    const r = await send("Runtime.evaluate", { expression, returnByValue: true });
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  async function until(expression, timeout = 10000) {
    const end = Date.now() + timeout;
    do { if (await evaluate(expression)) return; await delay(100); } while (Date.now() < end);
    throw Error("Missing OC state: " + expression);
  }
  async function click(selector, label) {
    await until("(()=>{const b=[...document.querySelectorAll("+JSON.stringify(selector)+")].find(x=>x.textContent.trim()==="+JSON.stringify(label)+");if(!b?.checkVisibility())return false;b.click();return true})()");
  }
  async function width(w) {
    await send("Emulation.setDeviceMetricsOverride", { width: w, height: 950, deviceScaleFactor: 1, mobile: false });
    await delay(100);
    assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth"), "OC horizontal overflow at "+w);
  }
  async function shot(selector, name) {
    if (!process.env.MZT_VISUAL_DIR || (process.env.MZT_CAPTURE_SCREENSHOTS === "false" && process.env.MZT_OC_CAPTURE_SCREENSHOTS !== "true")) return;
    await evaluate("document.querySelector("+JSON.stringify(selector)+").scrollIntoView({block:"+JSON.stringify(name.startsWith("view-")?"start":"center")+",behavior:'instant'})");
    await delay(450);
    const output = join(process.env.MZT_VISUAL_DIR, "oc02");
    await mkdir(output, { recursive: true });
    if (name.startsWith("view-")) assert.ok(await evaluate("(()=>{const r=document.querySelector('.oc').getBoundingClientRect();return r.top>=-2&&r.top<innerHeight/2;})()"),"OC view capture must show the start of the section");
    const png = await send("Page.captureScreenshot", { format: "png", fromSurface: true });
    await writeFile(join(output, name+".png"), Buffer.from(png.data, "base64"));
  }
  async function endRange(label) {
    const selector = 'input[aria-label="'+label+'"]';
    await until("Boolean(document.querySelector("+JSON.stringify(selector)+"))");
    await evaluate("document.querySelector("+JSON.stringify(selector)+").focus()");
    await send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "End", code: "End", windowsVirtualKeyCode: 35 });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: "End", code: "End", windowsVirtualKeyCode: 35 });
    await until("document.querySelector("+JSON.stringify(selector)+").value === '100'");
  }
  await send("Runtime.enable");
  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 950, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url: origin + "/observability" });
  await until("Boolean(document.querySelector('.oc .fd'))");
  assert.equal(await evaluate("document.querySelectorAll('.oc .fdl li').length"), 0, "Initial snapshot must not fabricate events");
  await click(".oc .fd button", "Пауза");
  const before = snapshotReads;
  queue = 37;
  // Keep the real query cadence; do not inject new state directly into React.
  const deadline = Date.now() + 45000;
  while (snapshotReads <= before && Date.now() < deadline) await delay(100);
  assert.ok(snapshotReads > before, "No real snapshot refresh");
  await until("document.querySelector('.oc .kpi')?.innerText.includes('37')");
  assert.equal(await evaluate("document.querySelectorAll('.oc .fdl li').length"), 0, "Paused feed changed");
  await click(".oc .fd button", "Продолжить");
  await until("document.querySelector('.oc .fdl')?.innerText.includes('30 → 37')");
  await click(".oc .fd button", "Платежи");
  assert.equal(await evaluate("document.querySelectorAll('.oc .fdl li').length"), 0, "Feed category leak");
  await click(".oc .fd button", "Очереди");
  await until("document.querySelectorAll('.oc .fdl li').length === 1");
  assert.match(await evaluate("document.querySelector('.oc .fdl li > small').textContent"), /^\d{2}:\d{2}:\d{2}$/,
    "A real snapshot timestamp must not be rendered as a dash");
  for (const w of [320,390,768,1440]) { await width(w); if (w !== 768) await shot(".oc .fd", "feed-"+w); }

  await click(".oc nav button", "Запросы");
  await until("Boolean(document.querySelector('.oc .oc-pleat'))");
  const initial = await evaluate("[...document.querySelectorAll('.oc-pleat line')].map(n=>n.getAttribute('x1')).join(',')");
  await shot(".oc-pleat", "pleat-normal-1440");
  await endRange("Сжать паузы");
  await until("document.querySelector('.oc-pleat svg').dataset.fraction === '1.000'");
  assert.notEqual(await evaluate("[...document.querySelectorAll('.oc-pleat line')].map(n=>n.getAttribute('x1')).join(',')"), initial);
  assert.ok(await evaluate("Boolean(document.querySelector('.oc-pleat line[stroke-dasharray]'))"), "Missing sample was discarded");
  for (const w of [320,390,768,1440]) { await width(w); if (w !== 768) await shot(".oc-pleat", "pleat-compressed-"+w); }

  await click(".oc nav button", "Задачи");
  await until("document.querySelectorAll('.oc-braid > svg polyline').length===3");
  await shot(".oc-braid", "braid-normal-1440");
  await endRange("Расплести очереди");
  await until("document.querySelector('.oc-braid polyline').getAttribute('points').split(' ').every(p=>p.endsWith(',37.00'))");
  for (const w of [320,390,768,1440]) { await width(w); if (w !== 768) await shot(".oc-braid", "braid-separated-"+w); }
  // Verify the original drawing click interaction, not just the native range.
  async function clickDrawing(selector) {
    const point = await evaluate("(()=>{const e=document.querySelector("+JSON.stringify(selector)+");e.scrollIntoView({block:'center',behavior:'instant'});const r=e.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()");
    await send("Input.dispatchMouseEvent", { type: "mousePressed", button: "left", clickCount: 1, ...point });
    await send("Input.dispatchMouseEvent", { type: "mouseReleased", button: "left", clickCount: 1, ...point });
  }
  await clickDrawing(".oc-braid > svg");
  await until("document.querySelector('.oc-braid > svg').dataset.fraction === '0.000'");
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await until("matchMedia('(prefers-reduced-motion: reduce)').matches");
  await clickDrawing(".oc-braid > svg");
  await until("document.querySelector('.oc-braid > svg').dataset.fraction === '1.000'");
  await send("Emulation.setEmulatedMedia", { features: [] });
  // MZT's own preference is authoritative too, even with OS motion enabled.
  await evaluate("document.documentElement.setAttribute('data-mzt-reduce-motion','')");
  await clickDrawing(".oc-braid > svg");
  assert.equal(await evaluate("document.querySelector('.oc-braid > svg').dataset.fraction"),"0.000");
  await clickDrawing(".oc-braid > svg");
  assert.equal(await evaluate("document.querySelector('.oc-braid > svg').dataset.fraction"),"1.000");
  await evaluate("document.documentElement.removeAttribute('data-mzt-reduce-motion')");
  // Full view matrix; each view retains the existing card layout and local data.
  const viewNames = [["Обзор","overview"],["Запросы","runtime"],["Задачи","background"],
    ["Интеграции","integrations"],["Хранилище","storage"],["Надёжность","reliability"]];
  for (const [label, id] of viewNames) {
    await click(".oc nav button", label);
    await until("new URLSearchParams(location.search).get('view') === "+JSON.stringify(id));
    await until("Boolean(document.querySelector('.oc .ch2 svg'))");
    for (const w of [320,360,375,390,430,768,1024,1440,1920]) {
      await width(w);
      if (w === 390 || w === 1440) {
        await evaluate("window.scrollTo(0,0)");
        await shot(".oc", "view-"+id+"-"+w);
      }
    }
  }
  console.log("OC-02 full responsive matrix: 54 view/width cases.");

  await click(".oc nav button", "Обзор");
  await until("Boolean(document.querySelector('.oc .fd'))");
  assert.equal(await evaluate("document.querySelectorAll('.oc .fdl li').length"), 0, "Feed must not retain an unmounted view");
  await evaluate("Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'))");
  await until("!document.querySelector('.oc-grid')");
  const hidden = requests.length;
  await delay(32000);
  assert.equal(requests.length, hidden, "Hidden center issued requests across a full refresh interval");
  await evaluate("delete document.hidden;document.dispatchEvent(new Event('visibilitychange'))");
  await until("Boolean(document.querySelector('.oc-grid'))");
  cfg.monitoring = false;
  await send("Page.navigate", { url: origin + "/observability?fixture=off" });
  await until("document.querySelector('.oc')?.innerText.includes('Мониторинг отключён')");
  assert.equal(await evaluate("document.querySelectorAll('.oc-grid').length"), 0);
  const denied = requests.length;
  role = "ADMIN";
  await send("Page.navigate", { url: origin + "/observability?fixture=denied" });
  await until("location.pathname !== '/observability'");
  assert.equal(requests.length, denied, "Non-owner requested monitoring data");
  assert.deepEqual(errors, [], "Browser exceptions");
  console.log("OC-02 real bundle: snapshot change, timestamps, pause/filter, zero/null compression, braid keyboard/pointer, 54 responsive cases, reduced motion, hidden/OFF/ADMIN passed.");
} finally {
  browser?.ws.close();
  await browser?.close();
  server.closeAllConnections();
  server.close();
  await rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 });
}
