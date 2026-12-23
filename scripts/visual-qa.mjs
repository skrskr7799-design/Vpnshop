import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { setTimeout as delay } from "node:timers/promises";
import { entryBudgets } from "./frontend-budgets.mjs";

const ingress = readFileSync(new URL("../ops/nginx/edge.conf", import.meta.url), "utf8");
const csp = ingress.match(/add_header Content-Security-Policy "([^"]+)" always;/)?.[1];
assert.ok(csp, "The TLS edge must define the document CSP");

export function serveAsset(req, res, mime, filename, body, { pwa = false } = {}) {
  res.setHeader("Content-Type", mime);
  if (filename.endsWith(".html")) res.setHeader("Content-Security-Policy", csp.replaceAll("${EDGE_BROWSER_PWA}", pwa ? "'self'" : "'none'"));
  if (/\.(css|js|html)$/.test(filename) && /\bgzip\b/.test(req.headers["accept-encoding"] ?? "")) {
    res.setHeader("Content-Encoding", "gzip");
    res.setHeader("Vary", "Accept-Encoding");
    res.end(gzipSync(body));
  } else res.end(body);
}

const snapshotWidths = [320, 390, 768, 1024, 1440, 1920];
const viewports = [320, 360, 375, 390, 428, 430, 768, 1024, 1440, 1920];
const textExists = value => "Boolean(document.querySelector('main')?.innerText.includes(" + JSON.stringify(value) + "))";
const monitor = `
  window.__mztMetrics = { lcp: null, cls: 0, cumulativeLayoutShift: 0, layoutShifts: [] };
  let windowStart = -1, previousShift = -1, windowValue = 0;
  const rect = r => ({ x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) });
  new PerformanceObserver(list => {
    for (const entry of list.getEntries()) window.__mztMetrics.lcp = entry.startTime;
  }).observe({ type: "largest-contentful-paint", buffered: true });
  new PerformanceObserver(list => {
    for (const entry of list.getEntries()) {
      if (entry.hadRecentInput) continue;
      const time = entry.startTime;
      if (windowStart < 0 || time - previousShift >= 1000 || time - windowStart >= 5000) {
        windowStart = time;
        windowValue = 0;
      }
      previousShift = time;
      windowValue += entry.value;
      const metrics = window.__mztMetrics;
      metrics.cls = Math.max(metrics.cls, windowValue);
      metrics.cumulativeLayoutShift += entry.value;
      if (metrics.layoutShifts.length < 30) metrics.layoutShifts.push({
        atMs: Math.round(time), value: entry.value,
        sources: (entry.sources ?? []).slice(0, 5).map(source => ({
          tag: source.node?.nodeName ?? null,
          classes: typeof source.node?.className === "string" ? source.node.className.slice(0, 120) : "",
          previous: rect(source.previousRect), current: rect(source.currentRect),
        })),
      });
    }
  }).observe({ type: "layout-shift", buffered: true });
`;

export async function visualQa({ site, dist, send, evaluate, until, origin, screens, prepare, afterLoad }) {
  const output = join(process.env.MZT_VISUAL_DIR, site);
  await mkdir(output, { recursive: true });
  await send("Page.enable");
  await send("Page.addScriptToEvaluateOnNewDocument", { source: monitor });
  const captureScreenshots = process.env.MZT_CAPTURE_SCREENSHOTS !== "false";
  const metrics = { responsive: [], listActions: [], performance: [], assets: {}, accessibility: {}, screenshots: { enabled: captureScreenshots, count: 0, supplemental: [], expandedSessions: [] } };
  console.log(`${site}: screenshot capture ${captureScreenshots ? "enabled" : "disabled (all responsive and performance checks retained)"}`);
  const viewport = (width, height = 900) => send("Emulation.setDeviceMetricsOverride", {
    width, height, deviceScaleFactor: 1, mobile: width < 768,
  });
  async function visit(screen) {
    await prepare(screen);
    if (new URL(screen.path, origin).hash) {
      await send("Page.navigate", { url: "about:blank" });
      await until('location.href === "about:blank"');
    }
    await evaluate("window.__mztPreviousDocument = true");
    await send("Page.navigate", { url: origin + screen.path });
    await until(`!window.__mztPreviousDocument && location.pathname === ${JSON.stringify(new URL(screen.path, origin).pathname)}`);
    await until(textExists(screen.ready));
    if (screen.afterLoad) await afterLoad(screen);
    await until("document.fonts.status === 'loaded'");
    await until(`(() => {
      const marks = [...document.querySelectorAll(".mz-brand-mark")].filter(mark => mark.checkVisibility());
      return marks.length === 1 && marks.every(mark => mark.complete && mark.naturalWidth > 0);
    })()`);
    assert.ok(await evaluate(`(() => {
      const mark = [...document.querySelectorAll(".mz-brand-mark")].find(mark => mark.checkVisibility());
      const { width, height } = mark.getBoundingClientRect();
      const home = mark.closest("a")?.getBoundingClientRect();
      const wordmark = mark.classList.contains("mz-brand-mark--wordmark");
      const resource = new URL(mark.currentSrc);
      const aspect = wordmark ? 747 / 250 : 1;
      return mark.alt === "MZT" && resource.origin === location.origin
        && resource.pathname.includes(wordmark ? "mzt-wordmark-dark-" : "mzt-master-")
        && Math.abs(mark.naturalWidth / mark.naturalHeight - aspect) < .02
        && Math.abs(width / height - aspect) < .02
        && (!home || (home.width >= 44 && home.height >= 44));
    })()`), `${site} ${screen.id} local logo and correct aspect ratio and usable home target`);
  }

  const screenIndex = ["# Chromium · " + site, "", "Сборка приложения с синтетическими API-данными.",
    captureScreenshots ? "Полная коллекция скриншотов." : "Проверки выполнены без сохранения PNG. Метрики и результаты: qa.json.", "",
    ...(captureScreenshots
      ? ["| Экран | Маршрут | " + snapshotWidths.join(" px | ") + " px |", "| --- | --- |" + " --- |".repeat(snapshotWidths.length)]
      : ["| Экран | Маршрут | Проверено размеров |", "| --- | --- | --- |"])];
  for (const screen of screens) {
    for (const width of viewports) {
      await viewport(width, width < 768 ? 844 : screen.id === "login" ? 810 : 920);
      await visit(screen);
      await evaluate("window.scrollTo(0,0)");
      // Measure final modal placement, not the transient translation/scale of
      // the entrance animation. Keep all exact geometry assertions below.
      await until('([...document.querySelectorAll("dialog[open]")].every(d=>!d.getAnimations().some(a=>a.playState==="running"||a.pending)))');
      const geometry = await evaluate(`({
        viewport: innerWidth, root: document.documentElement.scrollWidth,
        overflow: [...document.querySelectorAll("main, main *, header, header *")].filter(x => x.checkVisibility() && x.getBoundingClientRect().right > document.documentElement.clientWidth + 1 && !x.closest(".mz-table-scroll")).slice(0, 10).map(x => ({ tag: x.tagName, class: String(x.className).slice(0, 100), right: Math.round(x.getBoundingClientRect().right) })),
        headings: [...document.querySelectorAll('main h1')].filter(x => x.checkVisibility()).length,
        workspace: (() => {
          const rail = document.querySelector(".mz-floating-rail");
          if (!rail?.checkVisibility()) return null;
          const main = document.querySelector("main").getBoundingClientRect();
          const bounds = rail.getBoundingClientRect();
          return { width: bounds.width, margin: bounds.left, top: bounds.top, bottom: innerHeight - bounds.bottom, separation: main.left - bounds.right, work: main.width };
        })(),
        modal: (() => {
          const dialog = document.querySelector("dialog[open]:not(.mz-drawer)");
          const rect = dialog?.getBoundingClientRect();
          if (dialog?.classList.contains("mz-bottom-sheet") && innerWidth <= 820) return Math.abs(rect.bottom - innerHeight) <= 8 && getComputedStyle(dialog).borderTopLeftRadius === "26px" && getComputedStyle(dialog).borderBottomLeftRadius === "0px";
          if (dialog?.classList.contains("admin-notification-panel") && innerWidth >= 820) {
            const trigger = document.querySelector(".admin-notification-trigger button")?.getBoundingClientRect();
            return !!trigger && rect.left >= 8 && rect.bottom <= innerHeight - 8
              && rect.top >= trigger.bottom && rect.top - trigger.bottom <= 24 && Math.abs(rect.right - trigger.right) <= 8;
          }
          return !rect || Math.abs(rect.top + rect.bottom - innerHeight) <= 8;
        })(),
        unlabeled: [...document.querySelectorAll('input,select,textarea')].filter(x => x.checkVisibility() &&
          !x.labels?.length && !x.getAttribute('aria-label') && !x.hasAttribute('aria-labelledby')).map(x => x.name),
        narrow: [...document.querySelectorAll('.mz-button, .mz-disclosure-trigger, .mz-mobile-nav > a, .mz-mobile-nav > button, .mz-deck-bar > a, .mz-deck-bar > button')].filter(x => x.checkVisibility() &&
          (x.offsetHeight < 44 || x.offsetWidth < 44)).map(x => x.textContent.trim())
      })`);
      assert.ok(geometry.root <= width && geometry.viewport === width, `${site} ${screen.id} overflow at ${width}: ${JSON.stringify(geometry)}`);
      assert.ok(await evaluate(`(() => {
        const cut = [...document.querySelectorAll('[data-mzt-geometry="cipher-duo"],[data-mzt-geometry="cipher-quad"]')].filter(e=>e.checkVisibility());
        return cut.every(e => getComputedStyle(e).borderTopLeftRadius === (["panel","dialog"].includes(e.dataset.mztGeometrySize) ? "16px" : "14px") &&
          getComputedStyle(e).clipPath === "none" &&
          (!CSS.supports("clip-path", "shape(evenodd from 0 0, line to 100% 0, line to 100% 100%, close, move to 10px 10px, line to 20px 10px, line to 20px 20px, close)") ||
            (getComputedStyle(e,"::before").clipPath.startsWith("shape(") && getComputedStyle(e,"::after").clipPath.startsWith("shape("))));
      })()`), `${site} ${screen.id} signature paint does not clip content at ${width}px`);
      assert.ok(await evaluate(`(() => {
        const rows = [...document.querySelectorAll('.mz-command-dock[data-appearance="portal"] .mz-command-dock-trigger')].filter(e=>e.checkVisibility());
        return rows.every(e=>e.offsetHeight>=44 && e.offsetWidth>=44 && e.scrollWidth<=e.clientWidth+1 &&
          e.getAttribute("aria-controls") && document.getElementById(e.getAttribute("aria-controls")) && e.getAttribute("aria-label"));
      })()`), `${site} ${screen.id} portal target size and disclosure references at ${width}px`);
      assert.equal(geometry.headings, 1, `${site} ${screen.id} page heading`);
      if (width < 820 && !screen.guest) {
        await until(`(()=>{const bar=document.querySelector(".mz-deck-bar");return !bar?.checkVisibility()||!bar.getAnimations({subtree:true}).some(a=>a.playState==="running"||a.pending);})()`);
        assert.ok(await evaluate(`(()=>{const bar=document.querySelector(".mz-deck-bar");if(!bar?.checkVisibility())return true;const d=bar.closest(".mz-command-deck"),r=d.getBoundingClientRect(),b=bar.getBoundingClientRect(),items=[...bar.children],more=bar.querySelector(".mz-deck-more"),active=bar.querySelector("a[aria-current=page]"),expected=d.dataset.open==="true"||more.dataset.current==="true"?more:active;
          const featured=items.filter(x=>x.dataset.featured==="true");
          return r.left>=0&&r.right<=innerWidth&&getComputedStyle(d).borderTopLeftRadius==="27px"&&featured.length===(expected?1:0)&&(!expected||featured[0]===expected)&&items.every(x=>{const a=x.getBoundingClientRect(),l=x.querySelector(".mz-deck-label"),s=getComputedStyle(l);return x.getAttribute("aria-label")&&a.width>=44&&a.height===54&&a.left>=b.left-.5&&a.right<=b.right+.5&&getComputedStyle(x).borderTopLeftRadius==="19px"&&(x===expected?s.opacity==="1"&&l.clientWidth>0:s.opacity==="0"&&l.clientWidth===0);});
        })()`),`${site} ${screen.id} Forma route semantics and compact geometry at ${width}px`);
      }
      if (site === "admin" && ["support-thread","support-details-open"].includes(screen.id)) {
        assert.ok(await evaluate(`(() => {
          const card = document.querySelector(".admin-support-summary");
          const details = card?.querySelector(".admin-support-details");
          if (!card || !details || details.open !== ${screen.id === "support-details-open"}) return false;
          const bounds = card.getBoundingClientRect();
          const nodes = [...card.querySelectorAll(".admin-support-reference,.mz-badge,.mz-semantic-status,.admin-support-client,.admin-support-client-identity,.admin-support-profile,.admin-support-chip,summary,.admin-support-identifiers,.admin-support-order,.admin-support-identities")].filter(x => x.checkVisibility());
          return nodes.every(x => { const r=x.getBoundingClientRect(); return r.left>=bounds.left-1 && r.right<=bounds.right+1 && x.scrollWidth<=x.clientWidth+1; }) &&
            details.querySelectorAll("summary").length === 1;
        })()`), `Admin PP-04 summary fits at ${width}px (${screen.id})`);
      }
      if (site === "web" && (["login", "passkey-login", "register", "oauth-login", "login-registration-closed"].includes(screen.id) || screen.id.startsWith("login-quick-"))) {
        assert.ok(await evaluate(`(() => {
          const capsule = document.querySelector(".auth-mode");
          const items = [...(capsule?.querySelectorAll(".auth-mode__item") ?? [])];
          const current = capsule?.querySelector("[aria-current=page]");
          const bounds = capsule?.getBoundingClientRect();
          return !!bounds && items.length === 2 && capsule.querySelectorAll("[aria-current=page]").length === 1 &&
            current?.textContent.trim() === ${JSON.stringify(screen.id === "register" ? "Регистрация" : "Вход")} &&
            items.every(item => { const r = item.getBoundingClientRect(); return r.left >= bounds.left && r.right <= bounds.right &&
              r.height >= 44 && r.width >= 44 && item.scrollWidth <= item.clientWidth + 1; }) &&
            Boolean(capsule.querySelector("button:disabled")) === ${screen.id === "login-registration-closed"};
        })()`), `Web PP-08 auth capsule fits and exposes correct mode at ${width}px (${screen.id})`);
      }
      if ((site === "web" && screen.id === "passkey-login") || (site === "admin" && screen.id === "login")) {
        assert.ok(await evaluate(`(() => {
          const buttons=[...document.querySelectorAll("button.mz-passkey-login")].filter(b=>b.checkVisibility());
          if(buttons.length!==1)return false;
          const b=buttons[0],r=b.getBoundingClientRect(),p=b.parentElement.getBoundingClientRect(),svg=b.querySelector("svg");
          return b.type==="button" && b.getAttribute("aria-label")==="Войти с ключом доступа" && b.title===b.getAttribute("aria-label")+(b.hasAttribute("data-last-method")?" · Последний вход":"") &&
            b.textContent.trim()==="" && !!svg && svg.getAttribute("width")==="26" && svg.getAttribute("aria-hidden")==="true" &&
            r.width>=${site === "web" ? 54 : 56} && r.width<=64 && r.height>=48 && Math.abs((r.left+r.right)-(p.left+p.right))<=4 &&
            b.scrollWidth<=b.clientWidth+1 && r.left>=p.left-1 && r.right<=p.right+1;
        })()`), `${site} shared icon-only passkey sign-in at ${width}px`);
      }
      if (site === "web" && screen.id.startsWith("login-quick-")) {
        assert.ok(await evaluate(`(() => {
          const rail=document.querySelector(".oauth--quick .mz-action-rail"),buttons=[...rail.querySelectorAll(":scope > .mz-button")];
          const a=buttons[0]?.getBoundingClientRect(),b=buttons[1]?.getBoundingClientRect(),p=rail.getBoundingClientRect();
          return buttons.length===2&&buttons[0].matches("button.mz-passkey-login")&&buttons[1].getAttribute("aria-label")==="Войти через Telegram"&&
            buttons.every(x=>x.offsetWidth===54&&x.offsetHeight===54&&x.textContent.trim()===""&&x.checkVisibility()&&!x.hasAttribute("aria-pressed"))&&
            Math.abs(a.top-b.top)<1&&b.left-a.right>=8&&a.left>=p.left-1&&b.right<=p.right+1&&
            Math.abs(a.left+b.right-p.left-p.right)<3&&rail.getBoundingClientRect().top>=document.querySelector(".auth-form--signin").getBoundingClientRect().bottom;
        })()`),"Stable quick-entry geometry at "+width+"px ("+screen.id+")");
      }
      if (site === "web" && screen.path === "/account/connect") {
        // As with modal placement, measure settled paint, not a transition frame.
        await until(`(() => {
          const details=document.querySelector(".mzt-connect-details");
          return !!details && !details.getAnimations({subtree:true}).some(a=>(a.playState==="running"||a.pending)&&
            a.effect?.getTiming().iterations!==Infinity);
        })()`);
        const connectionState=await evaluate(`(() => {
          const button=document.querySelector(".mzt-connect-other"),details=document.querySelector(".mzt-connect-details"),summary=details?.querySelector("summary");
          if(!button||!summary||!details)return {missing:true};
          const connection=details.querySelector(".mzt-connection"),surface=getComputedStyle(details),trigger=getComputedStyle(summary);
          return {open:details.open,expanded:button.getAttribute("aria-expanded"),privateAbsent:!document.querySelector(".mzt-private,.mzt-qr"),
            targets:[button,summary].map(n=>({height:n.offsetHeight,width:n.offsetWidth,scroll:n.scrollWidth,client:n.clientWidth})),
            surfaceBorder:surface.borderTopWidth,triggerBorder:trigger.borderTopColor,
            connection:connection?{border:getComputedStyle(connection).borderTopWidth,scroll:connection.scrollWidth,client:connection.clientWidth}:null};
        })()`);
        const context=`Web PP-07 connection actions at ${width}px (${screen.id}): ${JSON.stringify(connectionState)}`;
        assert.ok(!connectionState.missing,context);
        assert.equal(connectionState.open,screen.id === "connection-actions-open",context);
        assert.equal(connectionState.expanded,String(connectionState.open),context);
        assert.ok(connectionState.privateAbsent,context);
        assert.ok(connectionState.targets.every(n=>n.height>=44&&n.width>=44&&n.scroll<=n.client+1),context);
        if(connectionState.open) {
          assert.equal(connectionState.surfaceBorder,"1px",context);
          assert.equal(connectionState.triggerBorder,"rgba(0, 0, 0, 0)",context);
          assert.ok(connectionState.connection,context);
          assert.equal(connectionState.connection.border,"0px",context);
          assert.ok(connectionState.connection.scroll<=connectionState.connection.client+1,context);
        }
      }
      if (site === "web" && screen.path.startsWith("/account/security")) {
        await until('Boolean(document.querySelector(".mzt-account-identity") && document.querySelectorAll(".mzt-profile-preferences .mz-switch input").length === 2)');
        assert.ok(await evaluate(`(() => {
          const identity=document.querySelector(".mzt-account-identity"),prefs=document.querySelector(".mzt-profile-preferences");
          const selectors=".mzt-account-name,.mzt-account-email,.mzt-preference-section,.mzt-preference-note";
          const name=identity.querySelector(".mzt-account-name[data-has-action]"),strong=name?.querySelector("strong"),lock=name?.querySelector(".mzt-account-name-lock button");
          if(innerWidth<=430&&name){
            if(!strong||!lock||lock.offsetWidth<44||lock.offsetHeight<44||strong.scrollWidth>strong.clientWidth+1)return false;
            const sr=strong.getBoundingClientRect(),lr=lock.getBoundingClientRect();
            if(sr.right<lr.right-1||sr.top<lr.bottom-1)return false;
          }
          const email=identity.querySelector(".mzt-account-email"),note=prefs.querySelector(".mzt-preference-note"),groups=[...prefs.querySelectorAll(".mzt-preference-section")];
          if(!email||!note||groups.length!==2||getComputedStyle(email).borderTopWidth!=="0px"||
            getComputedStyle(groups[1]).borderTopWidth!=="0px"||getComputedStyle(note).backgroundColor!=="rgba(0, 0, 0, 0)"||
            groups[1].getBoundingClientRect().top-groups[0].getBoundingClientRect().bottom<16) return false;
          return document.querySelectorAll(".mzt-account-identity").length===1 && document.querySelectorAll(".mzt-profile-preferences").length===1 &&
            [...document.querySelectorAll(selectors)].every(n=>n.scrollWidth<=n.clientWidth+1) &&
            identity.scrollWidth<=identity.clientWidth+1 && prefs.scrollWidth<=prefs.clientWidth+1 &&
            [...prefs.querySelectorAll(".mz-switch input")].every(input=>input.offsetWidth>=44 && input.offsetHeight>=44);
        })()`), `Web PP-06 profile fits at ${width}px (${screen.id})`);
      }
      if (site === "web" && screen.path === "/account") {
        await until('Boolean(document.querySelector(".mzt-overview-connection .mzt-overview-footer") && document.querySelector(".mzt-overview-support-link"))');
        assert.ok(await evaluate(`(() => {
          const grid = document.querySelector(".mzt-account-overview-bottom");
          const cards = [...grid.children].map(x => x.getBoundingClientRect());
          const gap = parseFloat(getComputedStyle(grid).columnGap);
          const two = grid.clientWidth >= 576 + gap;
          const sameRow = Math.abs(cards[0].top-cards[1].top)<1;
          const card = document.querySelector(".mzt-overview-connection");
          const row=card.querySelector(".mzt-connection__row"),footer=card.querySelector(".mzt-overview-footer"),support=grid.querySelector(".mzt-overview-support-link");
          if(getComputedStyle(row).backgroundColor!=="rgba(0, 0, 0, 0)" || getComputedStyle(footer).borderTopWidth!=="0px" ||
            getComputedStyle(support).borderTopWidth!=="0px") return false;
          const reveal=[...card.querySelectorAll("button")].find(b=>b.textContent.trim()==="Показать ссылку");
          if(reveal&&(!reveal.classList.contains("mz-button--secondary")||reveal.classList.contains("mz-button--primary")||reveal.offsetHeight<44))return false;
          return sameRow === two && [...grid.children,card].every(x=>x.scrollWidth<=x.clientWidth+1) &&
            [...card.querySelectorAll(".mzt-connection__row,.mzt-overview-footer,.mz-button")].filter(x=>x.checkVisibility()).every(x=>x.scrollWidth<=x.clientWidth+1) &&
            !document.querySelector(".mzt-private,.mzt-qr");
        })()`), `Web PP-05 overview fits and adapts at ${width}px`);
      }
      if (site === "admin" && screen.id === "dashboard") {
        await until('Boolean(document.querySelector(".admin-density-customers .admin-density-customer-link"))');
        assert.ok(await evaluate(`(() => {
          const grid = document.querySelector(".admin-balance-kpis");
          const cards = [...grid.children];
          const nodes = [...document.querySelectorAll(".admin-density-task-link,.admin-density-customer-link,.admin-density-conversion a")];
          return cards.length === 4 && (innerWidth > 550 || Math.abs(cards[0].getBoundingClientRect().top - cards[1].getBoundingClientRect().top) <= 1) &&
            [...document.querySelectorAll(".admin-density-task,.admin-dashboard-source,.admin-density-customer,.admin-balance-kpis .mz-metric")].every(n => n.scrollWidth <= n.clientWidth + 1) &&
            nodes.every(n => n.getBoundingClientRect().height >= 44 && n.scrollWidth <= n.clientWidth + 1);
        })()`), `Admin Dashboard Density fits and retains accessible links at ${width}px`);
      }
      if (site === "admin" && screen.id === "audit") {
        assert.ok(await evaluate(`(() => {
          const row = document.querySelector(".mz-event-row");
          if (!row) return false;
          const title = row.querySelector(".mz-event-title a");
          const time = row.querySelector(".mz-event-time");
          const actor = row.querySelector(".mz-event-actor");
          const a = title.getBoundingClientRect(), b = time.getBoundingClientRect();
          return a.height >= 43 && a.right <= b.left + 1 && b.top < a.bottom &&
            actor.getBoundingClientRect().top >= Math.min(a.bottom,b.bottom) - 1 &&
            row.querySelector(".mz-event-icon svg") && row.scrollWidth <= row.clientWidth + 1;
        })()`), `Compact audit metadata and accessible detail link at ${width}px`);
      }
      if (site === "web" && screen.id === "support-thread") {
        if (width >= 820) {
          // Preserve the existing desktop semantic header and geometry contract.
          assert.ok(await evaluate(`(() => {
            const h=document.querySelector(".mz-support-header:not([data-compact])");
            if(!h)return false;
            const bounds=h.getBoundingClientRect();
            const parts=["identity","status","updated","subject"].map(key=>h.querySelector(".mz-support-header-"+key));
            if(parts.some(x=>!x))return false;
            const rects=parts.map(x=>x.getBoundingClientRect());
            const overlap=(a,b)=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>1&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1;
            return rects.every(r=>r.left>=bounds.left-1&&r.right<=bounds.right+1)&&!rects.some((a,i)=>rects.slice(i+1).some(b=>overlap(a,b)))&&
              h.querySelector(".mz-support-header-category").textContent.trim().length>0&&h.querySelector(".mz-support-header-subject").scrollHeight<=h.querySelector(".mz-support-header-subject").clientHeight+1;
          })()`), `Customer desktop support header retains all metadata at ${width}px`);
        } else {
          await until('Boolean(document.querySelector(".mz-support-header[data-compact]"))');
          const bounds = await evaluate(`(() => {
            const h=document.querySelector(".mz-support-header[data-compact]"),shell=document.querySelector(".mzt-top"),w=document.querySelector(".mz-conversation-workspace"),chat=w.querySelector(".mz-conversation"),composer=w.querySelector(".mz-message-composer"),nav=document.querySelector(".mz-command-deck"),dock=w.querySelector(".mz-conversation-workspace-dock"),back=h.querySelector(".mz-conversation-back"),more=h.querySelector(".mz-conversation-dock-toggle");
            if(!h||!shell||!chat||!composer||!nav||!back||!more)return null;
            const r=e=>e.getBoundingClientRect(),last=chat.querySelector(".mz-message:last-child");
            return {shellBottom:r(shell).bottom,headerTop:r(h).top,headerBottom:r(h).bottom,chatTop:r(chat).top,chatBottom:r(chat).bottom,composerTop:r(composer).top,composerBottom:r(composer).bottom,navTop:r(nav).top,
              root:document.documentElement.scrollWidth,rootHeight:document.documentElement.scrollHeight,viewportHeight:innerHeight,dockHidden:dock.hidden,
              headerFits:h.scrollWidth<=h.clientWidth+1&&h.querySelector("h1").scrollWidth<=h.querySelector("h1").clientWidth+1,
              hits:[back,more].every(e=>r(e).width>=44&&r(e).height>=44),back:back.getAttribute("href"),
              chatScrollable:getComputedStyle(chat).overflowY==="auto",lastVisible:!last||r(last).bottom<=r(chat).bottom+1};
          })()`);
          assert.ok(bounds&&bounds.shellBottom<=bounds.headerTop+1&&bounds.headerBottom<=bounds.chatTop+1&&bounds.chatBottom<=bounds.composerTop+1&&bounds.composerBottom<=bounds.navTop+1&&bounds.root<=width&&bounds.rootHeight<=bounds.viewportHeight+1&&bounds.dockHidden&&bounds.headerFits&&bounds.hits&&bounds.back==="/account/support"&&bounds.chatScrollable&&bounds.lastVisible,
            `Mobile support workspace and composer clearance without page scrolling at ${width}px: ${JSON.stringify(bounds)}`);
          await evaluate('document.querySelector(".mz-conversation-dock-toggle").click()');
          try {
            await until('Boolean(document.querySelector(".mz-conversation-workspace[data-dock-open] .mz-command-dock-panel:not([hidden])"))');
            await until('[...document.querySelectorAll(".mz-conversation-workspace-dock,.mz-command-dock-panel:not([hidden])")].every(e=>!e.getAnimations().some(a=>a.playState==="running"||a.pending))');
            const expanded=await evaluate(`(() => {
              const w=document.querySelector(".mz-conversation-workspace"),chat=w.querySelector(".mz-conversation"),dock=w.querySelector(".mz-conversation-workspace-dock"),nav=document.querySelector(".mz-command-deck"),r=e=>e.getBoundingClientRect();
              return {chatBottom:r(chat).bottom,dockTop:r(dock).top,dockBottom:r(dock).bottom,navTop:r(nav).top,composerHidden:w.querySelector(".mz-conversation-workspace-composer").hidden,
                root:document.documentElement.scrollWidth,rootHeight:document.documentElement.scrollHeight,viewportHeight:innerHeight,
                tabs:[...dock.querySelectorAll(".mz-command-dock-trigger")].every(e=>e.offsetWidth>=44&&e.offsetHeight>=44&&e.scrollWidth<=e.clientWidth+1)};
            })()`);
            assert.ok(expanded.chatBottom<=expanded.dockTop+1&&expanded.dockBottom<=expanded.navTop+1&&expanded.composerHidden&&expanded.root<=width&&expanded.rootHeight<=expanded.viewportHeight+1&&expanded.tabs,
              `Expanded CommandDock remains above navigation at ${width}px: ${JSON.stringify(expanded)}`);
            await evaluate('document.querySelector(".mz-command-dock-trigger[aria-label^=Сведения]").click()');
            await until('(() => {const panel=document.querySelector(".mz-command-dock-panel:not([hidden])");return !!panel&&panel.querySelector("h3")?.textContent==="Сведения"&&panel.textContent.includes("Оплата")&&panel.textContent.includes("Обновлено:")&&!panel.querySelector(".mzt-product-links[data-kind=legal]");})()');
            await evaluate('document.querySelector(".mz-command-dock-trigger[aria-label^=История]").click()');
            await until('document.querySelector(".mz-command-dock-panel:not([hidden]) h3")?.textContent==="История"');
          } finally {
            await evaluate('document.querySelector(".mz-conversation-dock-toggle").click(); window.scrollTo(0,0)');
          }
          await until('!document.querySelector(".mz-conversation-workspace-composer").hidden && document.querySelector(".mz-conversation-workspace-dock").hidden');
        }
      }
      if (site === "web" && screen.id === "support" && width === 320) {
        const title = await evaluate(`(() => {
          const h = document.querySelector("main h1");
          const range = document.createRange();
          range.selectNodeContents(h);
          return range.getClientRects().length;
        })()`);
        assert.equal(title, 1, "Support heading fits on one line at 320px");
      }
      if (geometry.workspace) {
        assert.equal(geometry.workspace.width, 220, `${site} ${screen.id} rail width`);
        assert.equal(geometry.workspace.margin, 12, `${site} ${screen.id} rail margin`);
        assert.equal(geometry.workspace.top, 12, `${site} ${screen.id} rail top inset`);
        assert.equal(geometry.workspace.bottom, 12, `${site} ${screen.id} rail bottom inset`);
        assert.ok(geometry.workspace.separation >= 24, `${site} ${screen.id} rail separation`);
        if (site === "web") assert.ok(geometry.workspace.work <= 960, `${site} ${screen.id} work area width`);
      }
      if (!geometry.modal) {
        const modalEvidence = await evaluate('(()=>{const d=document.querySelector("dialog[open]:not(.mz-drawer)");if(!d)return null;const r=d.getBoundingClientRect(),s=getComputedStyle(d);return {className:d.className,viewport:[innerWidth,innerHeight],rect:{top:r.top,bottom:r.bottom,left:r.left,right:r.right},radii:[s.borderTopLeftRadius,s.borderBottomLeftRadius],transform:s.transform,animations:d.getAnimations().map(a=>({state:a.playState,pending:a.pending}))};})()');
        assert.fail(`${site} ${screen.id} dialog placement at ${width}px: ${JSON.stringify(modalEvidence)}`);
      }
      assert.deepEqual(geometry.unlabeled, [], `${site} ${screen.id} field labels`);
      assert.deepEqual(geometry.narrow, [], `${site} ${screen.id} control targets`);
      if (site === "admin" && screen.listActions) {
        const expected = screen.listActions.filter(label => width < 820 || label !== "Все поля");
        await until(`(() => {
          const lists=[...document.querySelectorAll('.admin-list-layout')].filter(e=>e.checkVisibility());
          return lists.length===1 && Boolean(lists[0].querySelector(':scope > .admin-list-results'));
        })()`);
        const actions = await evaluate(`(() => {
          const list=[...document.querySelectorAll('.admin-list-layout')].find(e=>e.checkVisibility());
          const toolbars=[...list.querySelectorAll(':scope > .admin-list-toolbar')].filter(e=>e.checkVisibility());
          const rail=toolbars[0]?.querySelector(':scope > .mz-action-rail');
          const controls=rail?[...rail.querySelectorAll(':scope > button')].filter(e=>e.checkVisibility()):[];
          const bounds=rail?.getBoundingClientRect();
          return { toolbarCount:toolbars.length, names:controls.map(e=>e.getAttribute('aria-label')),
            border:rail?getComputedStyle(rail).borderLeftWidth:null,
            targets:controls.every(e=>{const r=e.getBoundingClientRect();return r.width>=44&&r.height>=44&&r.left>=bounds.left-1&&r.right<=bounds.right+1&&r.top>=bounds.top-1&&r.bottom<=bounds.bottom+1;}),
            variants:controls.every(e=>e.classList.contains('mz-button')&&e.classList.contains('mz-icon-button')&&e.type==='button'&&Boolean(e.title)),
            panelReferences:controls.every(e=>!e.hasAttribute('aria-controls')||(e.getAttribute('aria-expanded')==='false'&&document.getElementById(e.getAttribute('aria-controls'))?.hidden===true)),
            density:controls.every(e=>!e.hasAttribute('aria-pressed')||e.getAttribute('aria-pressed')==='false'),
            singleton:controls.length!==1||getComputedStyle(controls[0]).borderLeftWidth==='1px',
            count:!!toolbars[0]?.querySelector('.mz-data-list-count'),
            duplicateHeader:!!list.querySelector(':scope > .admin-list-results > .mz-data-list-header')
          };
        })()`);
        assert.deepEqual(actions.names, expected, `Admin RF-02D ${screen.id} actions at ${width}`);
        assert.equal(actions.toolbarCount, expected.length ? 1 : 0, `Admin RF-02D ${screen.id} toolbar count at ${width}`);
        assert.ok(actions.targets && actions.variants && actions.panelReferences && actions.density && actions.count && !actions.duplicateHeader, `Admin RF-02D ${screen.id} accessible action contract at ${width}: ${JSON.stringify(actions)}`);
        assert.ok(expected.length>1 ? actions.border==="1px" : actions.border==="0px" && actions.singleton, `Admin RF-02D ${screen.id} actual capsule/singleton styling at ${width}: ${JSON.stringify(actions)}`);
        metrics.listActions.push({screen:screen.id,width,actions:actions.names,appearance:expected.length>1?"unified":"individual"});
      }
      if (site === "web" && ["orders","orders-long"].includes(screen.id)) {
        const record = await evaluate(`(() => {
          const card=document.querySelector(".mz-record-card[data-density=balanced]");
          if(!card || !card.closest(".mz-record-list"))return {present:false};
          const rect=e=>{const r=e.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height};};
          const bounds=rect(card);
          const selectors=[".mz-record-id",".mz-record-status",".mz-record-content",".mz-record-value",".mz-record-action",".mz-record-details"];
          const nodes=selectors.map(q=>card.querySelector(q));
          if(nodes.some(n=>!n))return {present:true,missing:selectors.filter((_,i)=>!nodes[i])};
          const [id,status,body,value,action,details]=nodes.map(rect);
          const link=card.querySelector(".mz-record-action a"), linkRect=link&&rect(link);
          return {present:true,bounds,slots:Object.fromEntries(nodes.map((n,i)=>[selectors[i],{...rect(n),scrollWidth:n.scrollWidth,clientWidth:n.clientWidth}])),
            checks:{
              contained:nodes.every(n=>{const r=rect(n);return r.left>=bounds.left-1&&r.right<=bounds.right+1&&n.scrollWidth<=n.clientWidth+1;}),
              header:id.right<=status.left+1 && Math.max(id.bottom,status.bottom)<=body.top+1,
              footer:body.bottom<=Math.min(value.top,action.top)+1 && value.right<=action.left+1,
              details:Math.max(value.bottom,action.bottom)<=details.top+1,
              hitTarget:!!linkRect&&linkRect.height>=44&&linkRect.width>=44
            },
            linkRect,href:link?.getAttribute("href"),
            price:card.querySelector(".mz-record-value").textContent.replace(/\\s/g," ").trim(),
            state:card.querySelector(".mz-record-status .mz-semantic-status__label")?.textContent};
        })()`);
        const context = `MZT Record at ${width}px (${screen.id}): ${JSON.stringify(record)}`;
        assert.ok(record.present && !record.missing, context);
        assert.deepEqual(record.checks, {contained:true,header:true,footer:true,details:true,hitTarget:true}, context);
        assert.equal(record.href, "/account/orders/order-smoke", context);
        // The default order snapshot uses 10000 RUB minor units, not the separate 27000 tariff.
        assert.equal(record.price, screen.id==="orders-long"?"1 249 990,00 ₽":"100,00 ₽", context);
        assert.equal(record.state, screen.id==="orders-long"?"Частичный возврат":"Ждёт оплаты", context);
      }
      if ((site === "web" && ["order","orders-long","subscription","security"].includes(screen.id)) || (site === "admin" && ["user-details","staff-details","staff-sessions","user-sessions","security","operations","operations-unavailable"].includes(screen.id))) {
        // Session rows intentionally hide their facts until expanded. Verify both states,
        // then restore the collapsed layout before capturing its visual evidence.
        const sessionScreen = site === "admin" && ["staff-sessions","user-sessions","security"].includes(screen.id);
        if (sessionScreen) {
          assert.ok(await evaluate(`(() => {
            const history=document.querySelector(".admin-session-history");
            const rows=[...document.querySelectorAll(".mz-session-detail")];
            const marker=document.querySelector(".mz-session-record[data-current] .mz-session-detail > summary");
            const current=${screen.id==="security" ? "marker" : "!marker && rows[0]?.querySelector('summary')"};
            const closed=[history,...rows];
            return !!history&&rows.length===2&&closed.every(node=>!node.open)
              &&!!current&&current.checkVisibility()&&current.offsetHeight>=44&&current.offsetWidth>=44
              &&history.querySelector(":scope > summary").checkVisibility()
              &&[...document.querySelectorAll(".mz-session-facts")].every(list=>!list.checkVisibility()||list.getBoundingClientRect().height===0);
          })()`), `Collapsed session rows at ${width}px (${screen.id})`);
          await evaluate('document.querySelectorAll(".admin-session-history,.mz-session-detail").forEach(node=>node.open=true)');
          await until(`[...document.querySelectorAll(".admin-session-history,.mz-session-detail")].every(node =>
            node.open && !node.querySelector(":scope > .mz-disclosure-reveal").getAnimations().some(a=>a.playState==="running"||a.pending))`);
        }
        try {
        const facts = await evaluate(`(() => {
          const lists=[...document.querySelectorAll("main dl.mz-record-facts")].filter(e=>e.getBoundingClientRect().width>0&&e.getBoundingClientRect().height>0&&e.checkVisibility());
          const failures=[];
          let pairs=0;
          for(const list of lists)for(const row of list.querySelectorAll(":scope > .mz-record-fact")){
            const dt=row.querySelector(":scope > dt"),dd=row.querySelector(":scope > dd");
            if(!dt||!dd){failures.push({reason:"missing semantic pair"});continue;}
            if(!dt.checkVisibility()||!dd.checkVisibility())continue;
            pairs++;
            const a=dt.getBoundingClientRect(),b=dd.getBoundingClientRect(),r=row.getBoundingClientRect();
            if(!((a.right<=b.left+1 || a.bottom<=b.top+1) && a.left>=r.left-1 && b.left>=r.left-1 && a.right<=r.right+1 && b.right<=r.right+1))
              failures.push({label:dt.textContent,reason:"pair overlap or bounds",labelRect:a.toJSON(),valueRect:b.toJSON(),rowRect:r.toJSON()});
          }
          const orderList=document.querySelector(".mz-record-details details[open] .mz-record-facts");
          const fullRef=document.querySelector(".mz-record-details details[open] .mz-record-reference code");
          return {lists:lists.length,pairs,failures,orderPairs:orderList?.querySelectorAll(":scope > .mz-record-fact").length??0,fullReference:fullRef?.textContent??null};
        })()`);
        const context=`MZT Facts at ${width}px (${screen.id}): ${JSON.stringify(facts)}`;
        assert.ok(facts.lists>=1 && facts.pairs>=1,context);
        assert.deepEqual(facts.failures,[],context);
        if(site==="web" && screen.id==="orders-long"){
          assert.equal(facts.orderPairs,5,context);
          assert.equal(facts.fullReference,"order-smoke",context);
        }
        if (sessionScreen) {
        const sessions=await evaluate(`(() => [...document.querySelectorAll(".mz-session-record")].map(card=>{
          const list=card.querySelector("dl.mz-record-facts.mz-session-facts");
          return {labels:[...(list?.querySelectorAll(":scope > .mz-record-fact > dt")??[])].map(n=>n.textContent),
            current:card.querySelector(".mz-session-current .mz-semantic-status[data-tone=neutral] .mz-semantic-status__label")?.textContent??null,
            network:card.textContent.includes("192.0.2.0/24"),raw:card.textContent.includes("Raw fixture UA must not render"),
            fits:!!list&&list.checkVisibility()&&list.getBoundingClientRect().width>0&&list.getBoundingClientRect().height>0&&list.scrollWidth<=list.clientWidth+1&&card.scrollWidth<=card.clientWidth+1};
        }))()`);
        assert.deepEqual(sessions,[
          {labels:["Последняя активность","Истекает",...(screen.id==="user-sessions"?[]:["Сеть при входе"])],current:screen.id==="security"?"Текущий сеанс":null,network:screen.id!=="user-sessions",raw:false,fits:true},
          {labels:["Последняя активность","Истекает"],current:null,network:false,raw:false,fits:true}
        ],`MZT admin session facts at ${width}px (${screen.id}): ${JSON.stringify(sessions)}`);
        }

        if (sessionScreen) {
          assert.ok(await evaluate(`(() => {
            const controls=[...document.querySelectorAll(".admin-session-groups summary,.admin-session-groups button")].filter(node=>node.checkVisibility());
            return document.documentElement.scrollWidth<=innerWidth&&controls.length>=3&&controls.every(node=>node.offsetHeight>=44&&node.offsetWidth>=44);
          })()`), `Expanded session bounds and targets at ${width}px (${screen.id})`);
          if (captureScreenshots && [390,1440].includes(width)) {
            await evaluate('document.querySelector(".mz-session-record").scrollIntoView({block:"start",inline:"nearest",behavior:"instant"});window.scrollBy(0,-64)');
            await delay(200);
            const image = await send("Page.captureScreenshot", {format:"png"});
            const file = `${screen.id}-${width}-expanded.png`;
            await writeFile(join(output,file), Buffer.from(image.data,"base64"));
            metrics.screenshots.expandedSessions.push({screen:screen.id,width,file});
            await evaluate("window.scrollTo(0,0)");
          }
        }
        if (site === "web" && screen.id === "security") {
          assert.ok(await evaluate(`(() => {
            const rows=[...document.querySelectorAll(".mz-session-record")];
            return rows.length>0 && rows.every(row=>{
              const details=row.querySelector(".mz-session-detail"),facts=row.querySelector(".mz-session-facts"),button=row.querySelector(".mz-session-body > button");
              return details?.open && facts?.checkVisibility() && button?.checkVisibility() && button.offsetWidth>=44 && button.offsetHeight>=44 &&
                !!row.querySelector(".mz-record-avatar[aria-hidden=true]") && !row.querySelector(".mz-session-status") &&
                !row.textContent.includes("RAW_USER_AGENT_FIXTURE") && row.scrollWidth<=row.clientWidth+1;
            }) && rows.filter(row=>row.hasAttribute("data-current")).length===1;
          })()`), `Client session record and current context at ${width}px`);
        }
        } finally {
          if (sessionScreen) await evaluate('document.querySelectorAll(".admin-session-history,.mz-session-detail").forEach(node=>node.open=false)');
        }
      }
      if (site === "web" && screen.id === "subscription") {
        const period=await evaluate(`(() => {
          const card=document.querySelector(".mz-record-list .mz-record-card");
          const list=[...document.querySelectorAll("details[open] .mz-record-facts")].find(n=>n.textContent.includes("Последняя проверка"));
          if(!card||!list)return null;
          const id=card.querySelector(".mz-record-id").getBoundingClientRect(),state=card.querySelector(".mz-record-status").getBoundingClientRect(),body=card.querySelector(".mz-record-content").getBoundingClientRect();
          return {reference:card.querySelector(".mz-record-id span")?.title,
            status:card.querySelector(".mz-record-status .mz-semantic-status[data-tone=neutral] .mz-semantic-status__label")?.textContent,
            labels:[...list.querySelectorAll(":scope > .mz-record-fact > dt")].map(n=>n.textContent),
            fits:card.scrollWidth<=card.clientWidth+1 && id.right<=state.left+1 && Math.max(id.bottom,state.bottom)<=body.top+1,
            hasOrderLink:!!card.querySelector(".mz-record-action a")};
        })()`);
        assert.deepEqual(period,{reference:"period-smoke",status:"Текущий период",labels:["Последняя проверка","Окончание покрытия","Следующее изменение"],fits:true,hasOrderLink:false},
          `MZT subscription record and connection facts at ${width}px: ${JSON.stringify(period)}`);
      }
      if (site === "web" && ["checkout","checkout-multi"].includes(screen.id)) {
        const result=await evaluate(`(() => {
          const list=document.querySelector("dialog[open] dl.mz-record-facts");
          if(!list)return null;
          const rows=[...list.querySelectorAll(":scope > .mz-record-fact")];
          return {pairs:rows.map(row=>[row.querySelector("dt").textContent,row.querySelector("dd").textContent.replace(/\\s/g," ")]),
            fits:rows.every(row=>{const a=row.querySelector("dt"),b=row.querySelector("dd"),r=row.getBoundingClientRect(),x=a.getBoundingClientRect(),y=b.getBoundingClientRect();return x.right<=y.left+1&&x.left>=r.left-1&&y.right<=r.right+1&&a.scrollWidth<=a.clientWidth+1&&b.scrollWidth<=b.clientWidth+1;})};
        })()`);
        const expected=screen.id==="checkout-multi"?[["Итого","270,00 ₽"],["Срок","3 мес."],["В среднем за месяц","≈ 90,00 ₽"],["Устройства","До 5"]]:[["Итого","100,00 ₽"],["Срок","1 мес."],["Устройства","До 3"]];
        assert.deepEqual(result,{pairs:expected,fits:true},`MZT checkout facts at ${width}px (${screen.id}): ${JSON.stringify(result)}`);
        const priority=await evaluate(`(() => {
          const sheet=document.querySelector("dialog[open].mzt-checkout-dialog"),facts=sheet?.querySelector(".mzt-checkout-facts"),rows=[...(facts?.querySelectorAll(":scope > .mz-record-fact")??[])];
          if(rows.length<2)return null;
          const total=rows[0].querySelector("dd"),other=rows.slice(1).map(r=>r.querySelector("dd"));
          const actions=sheet.querySelector(".mzt-checkout-actions"),primary=actions?.querySelector(".mz-button--primary"),cancel=actions?.querySelector(".mz-button--quiet");
          return {total:parseFloat(getComputedStyle(total).fontSize),others:other.map(e=>parseFloat(getComputedStyle(e).fontSize)),fits:total.scrollWidth<=total.clientWidth+1,actions:!!primary&&!!cancel&&primary.offsetHeight>=44&&cancel.offsetHeight>=44};
        })()`);
        assert.ok(priority&&priority.fits&&priority.actions&&priority.others.every(size=>priority.total>size),`PP-03 checkout hierarchy at ${width}px: ${JSON.stringify(priority)}`);
      }
      if (site === "web" && ["notices","notices-unread"].includes(screen.id)) {
        const result=await evaluate(`(() => {
          const card=document.querySelector("main .mz-record-list .mz-record-card");
          if(!card)return null;
          const body=card.querySelector(".mz-record-body"),footer=card.querySelector(".mz-record-footer"),button=footer?.querySelector("button");
          const rect=card.getBoundingClientRect(),b=body?.getBoundingClientRect(),f=footer?.getBoundingClientRect(),hit=button?.getBoundingClientRect();
          return {text:body?.textContent,state:card.querySelector(".mz-record-status .mz-semantic-status__label")?.textContent,
            instant:card.querySelector("time")?.dateTime?.length>0,layout:footer?.dataset.layout??null,
            fits:!!b&&b.left>=rect.left-1&&b.right<=rect.right+1&&body.scrollWidth<=body.clientWidth+1&&card.scrollWidth<=card.clientWidth+1&&(!f||f.top>=b.bottom-1),
            hit:button?hit.width>=44&&hit.height>=44:null,hasValue:!!card.querySelector(".mz-record-value")};
        })()`);
        const unread=screen.id==="notices-unread";
        assert.deepEqual(result,{text:"Проверка сообщения",state:unread?"Не прочитано":"Прочитано",instant:true,layout:unread?"action":null,fits:true,hit:unread?true:null,hasValue:false},
          `MZT notice record at ${width}px (${screen.id}): ${JSON.stringify(result)}`);
      }
      if (site === "admin" && ["user-details","user-devices","user-devices-ready"].includes(screen.id)) {
        const identity=await evaluate(`(() => {const host=document.querySelector(".customer-summary"),identity=host?.querySelector(".mz-record-identity"),avatar=identity?.querySelector(".mz-record-avatar");return {embedded:identity?.dataset.embedded==="true",host:host?.dataset.mztGeometry,inner:identity?.hasAttribute("data-mzt-geometry"),avatar:avatar?.textContent,heading:identity?.querySelector("h1")?.textContent,fits:!!identity&&identity.scrollWidth<=identity.clientWidth+1};})()`);
        assert.deepEqual(identity,{embedded:true,host:"cipher-duo",inner:false,avatar:"P",heading:"p•••@example.invalid",fits:true},`MZT admin Identity at ${width}px: ${JSON.stringify(identity)}`);
        if(screen.id!=="user-details"){
          const devices=await evaluate(`(() => [...document.querySelectorAll(".mz-device-record")].map(card=>{
            const action=card.querySelector(".mz-device-record-action"),trigger=action?.querySelector("details > summary"),form=action?.querySelector("details[open] > .mz-disclosure-reveal > .mz-disclosure-content > form"),r=card.getBoundingClientRect(),f=form?.getBoundingClientRect();
            return {name:card.querySelector(".mz-device-record-content strong")?.textContent,geometry:card.dataset.mztGeometry,
              state:card.querySelector(".mz-semantic-status[data-tone=success] .mz-semantic-status__label")?.textContent,
              action:!!trigger,form:!!form,fit:card.scrollWidth<=card.clientWidth+1&&(!f||f.left>=r.left-1&&f.right<=r.right+1&&f.width>=r.width-60),
              noPhantomAction:!!trigger || (!action && getComputedStyle(card).gridTemplateColumns.trim().split(/\\s+/).length===2),
              dimensions:{card:r.toJSON(),cardScroll:card.scrollWidth,cardClient:card.clientWidth,action:action?.getBoundingClientRect().toJSON(),form:f?.toJSON(),formMaxWidth:form?getComputedStyle(form).maxWidth:null,content:form?.parentElement.getBoundingClientRect().toJSON()},
              dates:card.querySelector(".mz-device-record-content")?.innerText.includes("Добавлено")&&card.querySelector(".mz-device-record-content")?.innerText.includes("Обновлено")};
          }))()`);
          assert.deepEqual(devices.map(({dimensions,...device})=>device),[
            {name:"Synthetic Android",geometry:"cipher-duo",state:"Зарегистрировано",action:screen.id==="user-devices-ready",form:screen.id==="user-devices-ready",fit:true,noPhantomAction:true,dates:true},
            {name:"Windows",geometry:"cipher-duo",state:"Зарегистрировано",action:false,form:false,fit:true,noPhantomAction:true,dates:true}
          ],`MZT admin Graphite records at ${width}px (${screen.id}): ${JSON.stringify(devices)}`);
        }
      }
      if (site === "admin" && screen.id === "staff-details") {
        const identity=await evaluate(`(() => {
          const identity=document.querySelector("main .mz-record-identity[data-appearance=signature]");
          const avatar=identity?.querySelector(".mz-record-avatar");
          return {embedded:identity?.dataset.embedded==="true",host:identity?.parentElement.dataset.mztGeometry,inner:identity?.hasAttribute("data-mzt-geometry"),
            avatar:avatar?.textContent,heading:identity?.querySelector("h1")?.textContent,role:!!identity?.querySelector(".mz-record-role")?.textContent,
            state:identity?.querySelector(".mz-semantic-status[data-tone=success] .mz-semantic-status__label")?.textContent,
            fits:!!identity&&identity.scrollWidth<=identity.clientWidth+1};
        })()`);
        assert.deepEqual(identity,{embedded:true,host:"cipher-duo",inner:false,avatar:"T",heading:"team-operator",role:true,state:"Активен",fits:true},`MZT staff Identity at ${width}px: ${JSON.stringify(identity)}`);
      }
      if (site === "admin" && ["operations","operations-unavailable"].includes(screen.id)) {
        const configuration=await evaluate(`(() => {
          const lists=[...document.querySelectorAll("dl.mz-record-facts.admin-service-facts")];
          return lists.map(list=>[...list.querySelectorAll(":scope > .mz-record-fact")].map(row=>{
            const status=row.querySelector(".mz-semantic-status");
            return [row.querySelector("dt").textContent,status?.querySelector(".mz-semantic-status__label")?.textContent,status?.dataset.tone,status?.dataset.known];
          }));
        })()`);
        assert.deepEqual(configuration,[
          [["Регистрация","Включено","success","true"],["Приём платежей","Отключено","neutral","true"],["Поддержка","Включено","success","true"],["Режим обслуживания","Отключено","neutral","true"]],
          [["Remnawave",screen.id==="operations"?"Отключено":"Не проверено",screen.id==="operations"?"neutral":"attention","true"],["Почтовая отправка","Отключено","neutral","true"],["Telegram","Не проверено","attention","true"],["Google","Отключено","neutral","true"],["Platega","Не допущено","danger","true"]]
        ],`MZT service facts at ${width}px (${screen.id}): ${JSON.stringify(configuration)}`);
      }
      if (site === "web" && screen.id === "order" && width === 320) {
        assert.ok(await evaluate(`(() => {
          const states = [...document.querySelectorAll(".mz-record-facts .mz-semantic-status")];
          return states.length >= 3 && states.every(s => {
            const label = s.querySelector(".mz-semantic-status__label"), svg = s.querySelector("svg");
            if (!label || !svg || s.scrollWidth > s.clientWidth + 1) return false;
            const node = label.firstChild;
            for (const word of node.textContent.matchAll(/\\S+/g)) {
              const range = document.createRange();
              range.setStart(node, word.index); range.setEnd(node, word.index + word[0].length);
              if (range.getClientRects().length !== 1) return false;
            }
            return true;
          });
        })()`), "Semantic order statuses preserve icon, label and intact words at 320px");
      }
      if (site === "web" && screen.id === "dashboard" && width === 320) {
        assert.ok(await evaluate(`(() => {
          const heading = document.querySelector(".mz-page-heading h1");
          return heading?.textContent === "Roman_With_24_Characters" && heading.querySelectorAll("wbr").length === 3;
        })()`), "Full customer name with preferred separator breaks");
      }
      if ([320,390].includes(width) && (site === "web" && ["plans","support-thread"].includes(screen.id) ||
          site === "admin" && screen.id === "user-details")) {
        const clearance = await evaluate(`(() => {
          const nav = document.querySelector(".mz-command-deck, .mz-mobile-nav");
          const controls = [...document.querySelectorAll("main a, main button, main input, main textarea, main summary")]
            .filter(x => x.checkVisibility() && !x.closest("dialog"));
          const last = controls.at(-1);
          if (!nav || !last || !nav.checkVisibility()) return null;
          last.scrollIntoView({block: "end", inline: "nearest", behavior: "instant"});
          const target = last.getBoundingClientRect();
          return { bottom: target.bottom, top: target.top, navTop: nav.getBoundingClientRect().top };
        })()`);
        assert.ok(clearance && clearance.top >= -1 && clearance.bottom <= clearance.navTop + 1,
          `${site} ${screen.id} bottom navigation clearance at ${width}: ${JSON.stringify(clearance)}`);
        await evaluate("window.scrollTo(0,0)");
      }
      if (site === "admin" && width < 820) {
        const recordOverflow = await evaluate(`(() => {
          const failures=[];
          for(const host of document.querySelectorAll(".admin-table-responsive .mz-table-scroll")){
            if(!host.checkVisibility())continue;
            if(host.scrollWidth>host.clientWidth+1)failures.push({kind:"scroll",width:host.clientWidth,scroll:host.scrollWidth});
            for(const row of host.querySelectorAll("tbody tr")){
              if(!row.checkVisibility())continue;
              const r=row.getBoundingClientRect();
              for(const cell of row.querySelectorAll("td[data-column]")){
                if(!cell.checkVisibility())continue;
                const c=cell.getBoundingClientRect();
                if(c.left<r.left-1||c.right>r.right+1||cell.scrollWidth>cell.clientWidth+1)failures.push({kind:"cell",column:cell.dataset.column,width:cell.clientWidth,scroll:cell.scrollWidth});
                for(const status of cell.querySelectorAll(".mz-semantic-status")){
                  const s=status.getBoundingClientRect();
                  if(status.checkVisibility()&&(s.left<c.left-1||s.right>c.right+1||status.scrollWidth>status.clientWidth+1))failures.push({kind:"status",column:cell.dataset.column});
                }
              }
            }
          }
          return failures;
        })()`);
        assert.deepEqual(recordOverflow,[],`Admin mobile record overflow at ${width}px (${screen.id})`);
      }
      if(site==="admin"&&screen.id==="user-subscription"){
        const labels=await evaluate(`[...document.querySelectorAll(".admin-customer [role=tabpanel] dl dt")].map(e=>e.textContent.trim())`);
        for(const label of ["Изменения на панели разрешены","Привязка к панели","Удержания доступа","Привязка подтверждена","Подтверждённая ревизия"])assert.ok(labels.includes(label),"Missing subscription label: "+label);
        for(const label of ["canChange","binding","holds","confirmedAt","confirmedRevision"])assert.ok(!labels.includes(label),"Raw subscription field: "+label);
      }
      if(site==="admin" && ["staff","staff-archive","staff-invites"].includes(screen.id)){
        const expected=screen.id==="staff-archive"?"/staff?status=ARCHIVED":screen.id==="staff-invites"?"/staff/invitations":"/staff";
        assert.ok(await evaluate(`(() => {const n=document.querySelector('[aria-label="Разделы сотрудников"]');const a=[...n.querySelectorAll("a")];return a.length===3&&a.filter(e=>e.getAttribute("aria-current")==="page").length===1&&n.querySelector('[aria-current="page"]').getAttribute("href")===${JSON.stringify(expected)}&&a.every(e=>e.offsetHeight>=44&&e.offsetWidth>=44&&e.scrollWidth<=e.clientWidth+1);})()`),"Staff navigation active context at "+width+"px");
        if(screen.id==="staff-archive")assert.ok(await evaluate('document.querySelector("main h1")?.textContent==="Архив сотрудников"'),"Explicit archive heading");
      }
      if(site==="admin" && screen.id==="staff-details"){
        assert.ok(await evaluate(`(() => {const nav=document.querySelector('nav[aria-label="Связанные разделы сотрудника"]');const links=[...nav.querySelectorAll("a")];return links.length===5&&links.every(a=>a.offsetHeight>=44&&a.offsetWidth>=44&&a.querySelectorAll("svg").length===2&&a.scrollWidth<=a.clientWidth+1)&&!nav.querySelector("button,summary");})()`),"Staff related route bounds and native link semantics at "+width+"px");
      }
      if(site==="admin" && ["staff-keys","staff-invites","staff-resets","customer-keys"].includes(screen.id)){
        const expected=screen.id==="customer-keys"?["key-customer","key-customer-2"]:screen.id==="staff-keys"?["key-04","key-05"]:screen.id==="staff-invites"?["invite-04","invite-05"]:["reset-04","reset-05"];
        assert.ok(await evaluate(`(() => {
          const host=document.querySelector(".admin-list-results .mz-record-list");
          const cards=[...host.querySelectorAll(":scope > li > .mz-record-card")];
          const ids=${JSON.stringify(expected)};
          const counts=${JSON.stringify(["staff-keys","customer-keys"].includes(screen.id)?[1,1]:screen.id==="staff-invites"?[1,0]:[2,0])};
          return cards.length===ids.length && cards.every((card,i)=>{
            const facts=card.querySelector(".mz-record-facts"),controls=[...card.querySelectorAll(".mz-record-action .command > summary")];
            return facts?.textContent.includes(ids[i])&&card.scrollWidth<=card.clientWidth+1&&controls.length===counts[i]&&controls.every(e=>e.offsetHeight>=44&&e.offsetWidth>=44);
          }) && !host.querySelector("table");
        })()`),"Staff records retain exact identity and eligible row actions at "+width+"px");
        if(["staff-keys","customer-keys"].includes(screen.id)) assert.ok(await evaluate(`(() => {const bulk=document.querySelector('[aria-label="Действия со всеми ключами"]');return !!bulk&&!bulk.closest(".mz-record-list")&&bulk.querySelector(".command > summary")?.textContent.trim()===${JSON.stringify(screen.id==="staff-keys"?"Отозвать все ключи и завершить сеансы":"Отозвать все ключи клиента")};})()`),"Bulk key action stays outside individual records");
      }
      if(site==="admin" && screen.id==="user-registrations"){
        assert.ok(await evaluate(`(() => {const c=document.querySelector(".admin-list-results .mz-record-list .mz-record-card");return !!c&&c.querySelector("h2")?.textContent==="pending@example.invalid"&&c.querySelector(".mz-record-status .mz-semantic-status")&&c.querySelector(".mz-record-facts")&&c.querySelectorAll(".mz-record-action .mz-action-rail[data-layout=disclosures] .command > summary").length===2&&[...c.querySelectorAll(".mz-record-action .command > summary")].every(a=>a.offsetHeight>=44&&a.offsetWidth>=44)&&!c.querySelector(".mz-record-details .command")&&c.scrollWidth<=c.clientWidth+1;})()`),"Registration commands belong to the shared record at "+width+"px");
      }
      if(site==="admin" && screen.id==="staff-resets"){
        assert.ok(await evaluate(`(() => {const rail=document.querySelector('.mz-action-rail[data-layout="disclosures"]');const rows=[...rail.querySelectorAll(":scope > details > summary")];const a=rows[0]?.getBoundingClientRect(),b=rows[1]?.getBoundingClientRect();return rows.length===2&&rows.every(e=>e.offsetHeight>=44&&e.offsetWidth>=44)&&(b.top-a.bottom>=7||b.left-a.right>=7);})()`),"TOTP actions retain a visible gap at "+width+"px");
      }
      if(site==="admin" && ["staff-keys","staff-invites","staff-resets","staff-restore","customer-keys","user-registrations"].includes(screen.id)){
        assert.ok(await evaluate(`(() => {
          const rows=[...document.querySelectorAll('.mz-disclosure--action:is([data-action-variant="attention"],[data-action-variant="danger"]):not([data-icon-only="true"])')].filter(e=>e.querySelector("summary")?.checkVisibility());
          return rows.length>0&&rows.every(row=>{
            const trigger=row.querySelector(":scope > summary"),glyph=trigger.querySelector(".mz-disclosure-icon");
            const probe=document.createElement("span");row.append(probe);
            const danger=row.dataset.actionVariant==="danger";
            probe.style.color="var(--mz-text)";probe.style.backgroundColor=trigger.matches(":hover")?"var(--mz-hover)":"var(--mz-surface)";
            probe.style.borderTopColor=trigger.matches(":hover")?(danger?"var(--mz-danger)":"var(--mz-warning)"):(danger?"var(--mz-action-critical-border)":"var(--mz-action-attention-border)");
            const a=getComputedStyle(trigger),p=getComputedStyle(probe);
            const ok=row.classList.contains("mz-action-contour")&&a.color===p.color&&a.backgroundColor===p.backgroundColor&&a.borderTopColor===p.borderTopColor&&trigger.offsetHeight>=44;
            probe.style.color=danger?"var(--mz-danger)":"var(--mz-warning)";
            const iconOK=!!glyph&&getComputedStyle(glyph).color===getComputedStyle(probe).color;probe.remove();return ok&&iconOK;
          });
        })()`),"Full semantic disclosures use neutral Contour at "+width+"px ("+screen.id+")");
      }
      if(site==="admin" && ["staff-archive-confirm","staff-restore-confirm","staff-unarchive-confirm"].includes(screen.id)){
        assert.ok(await evaluate(`(() => {const d=document.querySelector("dialog[open]"),r=d?.querySelector('[aria-label="Результат операции"]'),p=d?.querySelector("input[name=password]"),c=d?.querySelector("input[name=code]"),b=d?.querySelector('button[type="submit"]');return !!r&&!!p?.required&&!!c?.required&&!!b&&b.offsetHeight>=44&&d.scrollWidth<=d.clientWidth+1&&!r.querySelector("input");})()`),"Staff lifecycle review and proof at "+width+"px");
      }
      if(site==="admin" && ["offer-versions","offer-history"].includes(screen.id)){
        assert.ok(await evaluate(`(() => {
          const offers=[...document.querySelectorAll(".admin-plan-offers > li")],bulk=document.querySelector('[aria-label="Управление всеми предложениями"]');
          const titles=["Снять предложение · RUB · 1 мес.","Снять предложение · USD · 3 мес."];
          return offers.length===2&&offers.every((offer,i)=>{
            const controls=[...offer.querySelectorAll(":scope > details.command > summary")];
            return controls.length===1&&controls[0].textContent.trim()===titles[i]&&controls[0].offsetHeight>=44&&controls[0].offsetWidth>=44&&offer.scrollWidth<=offer.clientWidth+1;
          })&&!!bulk&&!bulk.closest(".admin-plan-offers")&&bulk.querySelector(".command > summary")?.textContent.trim()==="Снять все предложения тарифа";
        })()`),"Retirement controls stay with individual terms; bulk remains separate at "+width+"px");
        if(screen.id==="offer-history") assert.ok(await evaluate(`(() => {
          const card=document.querySelector('[aria-label="Запланированные публикации"] .mz-record-card'),action=card?.querySelector(".mz-record-action .command > summary");
          return card?.querySelector("h2")?.textContent==="Будущая публикация"&&action?.textContent.trim()==="Отменить запланированную публикацию"&&action.offsetHeight>=44&&card.scrollWidth<=card.clientWidth+1;
        })()`),"Scheduled cancellation stays inside its record at "+width+"px");
      }
      if(site==="web" && ["order","order-refunds"].includes(screen.id)){
        const heading=await evaluate(`(() => {
          const h=document.querySelector(".mzt-order-summary-heading"),name=h?.querySelector("h2"),price=h?.querySelector(".mzt-price");
          if(!h||!name||!price)return null;
          const bounds=h.getBoundingClientRect(),a=name.getBoundingClientRect(),b=price.getBoundingClientRect();
          return {fits:[name,price].every(e=>e.scrollWidth<=e.clientWidth+1&&e.getBoundingClientRect().right<=bounds.right+1),
            separate:a.right<=b.left+1||a.bottom<=b.top+1,price:price.textContent,help:!!document.querySelector('.mzt-order-spatial-target a[href^="/account/support?orderId="]')};
        })()`);
        assert.ok(heading&&heading.fits&&heading.separate&&heading.price&&heading.help,`PP-03 order heading at ${width}px: ${JSON.stringify(heading)}`);
        assert.ok(await evaluate(`(() => {
          const section=document.querySelector('[aria-label="Подтверждённые возвраты"]'),card=section?.querySelector(".mz-record-card"),capture=[...document.querySelectorAll(".mzt-history-list .mz-record-facts")].find(node=>node.textContent.includes("Подтверждённое поступление"));
          return !!card&&card.querySelector("h2")?.textContent.includes("10")&&card.querySelector(".mz-record-facts")?.textContent.includes("Подтверждён")&&!section.closest(".mzt-panel")&&!section.querySelector("button")&&card.scrollWidth<=card.clientWidth+1&&!!capture&&capture.textContent.includes("100")&&[...card.querySelectorAll(".mz-record-fact"),...capture.querySelectorAll(".mz-record-fact")].every(row=>{const dt=row.querySelector("dt")?.getBoundingClientRect(),dd=row.querySelector("dd")?.getBoundingClientRect();return row.hasAttribute("data-fact-wide")&&dt&&dd&&dt.bottom<=dd.top+1;});
        })()`),"Confirmed refunds are separate from payment controls and captures remain within their attempt at "+width+"px");
      }
      if(site==="admin" && screen.id==="panel-inventory"){
        assert.ok(await evaluate(`(() => {
          const cards=[...document.querySelectorAll('[aria-label="История запусков сверки"] .mz-record-card')];
          return cards.length===2&&cards.every((card,i)=>{
            const p=card.querySelector("progress"),link=card.querySelector("a"),actions=[...card.querySelectorAll(".mz-record-action .command > summary")];
            return p?.value===(i?251:50)&&p.max===251&&link?.getAttribute("href")===(i?"/operations/inventory/inventory-completed":"/operations/inventory/inventory-fixture")&&link.offsetHeight>=44&&
              actions.length===(i?2:0)&&actions.every(a=>a.offsetHeight>=44&&a.offsetWidth>=44)&&card.scrollWidth<=card.clientWidth+1;
          });
        })()`),"Inventory history scan progress, exact navigation and row-local adoption controls at "+width+"px");
      }
      if(site==="admin" && screen.id==="panel-adoption"){
        assert.ok(await evaluate(`(() => {
          const cards=[...document.querySelectorAll('[aria-label="Записи расхождений"] .mz-record-card')];
          return cards.length===5&&cards.every((card,i)=>{
            const actions=[...card.querySelectorAll(".mz-record-action .command > summary")];
            return card.querySelector("h2")?.textContent==="Профиль · "+(771+i)&&actions.length===[1,0,2,1,1][i]&&actions.every(a=>a.offsetHeight>=44&&a.offsetWidth>=44)&&card.scrollWidth<=card.clientWidth+1;
          })&&!!cards[2].querySelector(".mz-impact-preview")&&cards[3].textContent.includes("Принятие недоступно")&&!document.body.textContent.includes("b".repeat(64));
        })()`),"Finding preview, exact identity and eligible record actions at "+width+"px");
      }
      if(site==="admin" && screen.id==="fulfillment-details"){
        assert.ok(await evaluate(`(() => {const card=document.querySelector(".mz-record-card"),action=card?.querySelector(".mz-record-action .command > summary");return !!card&&card.textContent.includes("job-pending")&&action?.textContent.trim()==="Запросить повторную проверку"&&action.offsetHeight>=44&&action.offsetWidth>=44&&card.scrollWidth<=card.clientWidth+1;})()`),"Job detail uses contextual record action at "+width+"px");
      }
      metrics.responsive.push({ screen: screen.id, width });
      if (captureScreenshots && snapshotWidths.includes(width)) {
        if (screen.captureSelector) {
          const selector=JSON.stringify(screen.captureSelector);
          assert.ok(await evaluate("(() => {const node=document.querySelector("+selector+");if(!node?.checkVisibility())return false;node.scrollIntoView({block:'start',inline:'nearest',behavior:'instant'});window.scrollBy(0,-64);return true;})()"),site+" "+screen.id+" capture target is visible");
        } else await evaluate("window.scrollTo(0,0)");
        await delay(200);
        const screenshot = await send("Page.captureScreenshot", { format: "png" });
        await writeFile(join(output, `${screen.id}-${width}.png`), Buffer.from(screenshot.data, "base64"));
        metrics.screenshots.count++;
        // Keep the original viewport evidence. Capture the form end separately
        // at representative narrow/desktop widths, only when requested.
        if(screen.captureEnd && [320,390,1440].includes(width)){
          const selector=JSON.stringify(screen.captureSelector);
          const target=await evaluate("(() => {const host=document.querySelector("+selector+");const submit=[...host.querySelectorAll('button[type=submit]')].filter(e=>e.checkVisibility()).at(-1);const end=submit??host;end.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});const r=end.getBoundingClientRect();return {top:r.top,bottom:r.bottom,viewport:innerHeight,submit:!!submit};})()");
          assert.ok(target.submit && target.top>=-1 && target.bottom<=target.viewport+1,site+" "+screen.id+" form submit reachable: "+JSON.stringify(target));
          const extra=await send("Page.captureScreenshot",{format:"png"});
          const file=`${screen.id}-${width}-end.png`;
          await writeFile(join(output,file),Buffer.from(extra.data,"base64"));
          metrics.screenshots.supplemental.push({screen:screen.id,width,file});
        }
      }
    }
    const evidence = captureScreenshots
      ? snapshotWidths.map(width => `[${width} px](${screen.id}-${width}.png)`).join(" | ")
      : String(viewports.length);
    screenIndex.push(`| ${screen.id} | \`${screen.path}\` | ${evidence} |`);
    await writeFile(join(output, "INDEX.md"), screenIndex.join("\n") + "\n");
  }

  await viewport(390, 844);
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await visit(screens[0]);
  assert.equal(await evaluate("matchMedia('(prefers-reduced-motion: reduce)').matches"), true);
  assert.equal(await evaluate("Number.parseFloat(getComputedStyle(document.querySelector('.mz-button')).transitionDuration) <= 0.00001"), true);
  await send("Emulation.setEmulatedMedia", { features: [] });
  // Half of a 640 px window exercises reflow at 200% browser zoom without a physical device.
  const zoomScreens = screens.filter(screen => ["login", "dashboard", "connection", "checkout", "security", "users",
    "order-finance", "offer-confirmation"].includes(screen.id));
  for (const screen of zoomScreens) {
    await viewport(320, 844);
    await visit(screen);
    await send("Emulation.setPageScaleFactor", { pageScaleFactor: 2 });
    assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth"), `${site} ${screen.id} reflow`);
    await send("Emulation.setPageScaleFactor", { pageScaleFactor: 1 });
    await evaluate("document.body.style.zoom = 2");
    await viewport(640, 900);
    assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth"), `${site} ${screen.id} 200% layout`);
    await evaluate("document.body.style.removeProperty('zoom')");
  }
  const contrast = await evaluate(`(() => {
    const style = getComputedStyle(document.documentElement);
    const luminance = token => {
      const hex = style.getPropertyValue(token).trim().slice(1);
      const [r, g, b] = hex.match(/../g).map(part => parseInt(part, 16) / 255)
        .map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4);
      return .2126 * r + .7152 * g + .0722 * b;
    };
    const pair = (first, second) => {
      const levels = [luminance(first), luminance(second)].sort((a,b) => b - a);
      return Number(((levels[0] + .05) / (levels[1] + .05)).toFixed(2));
    };
    return {
      body: pair('--mz-text','--mz-surface'), secondary: pair('--mz-muted','--mz-raised'),
      primaryButton: pair('--mz-on-violet','--mz-violet'), fieldBorder: pair('--mz-control-border','--mz-raised'),
      focus: pair('--mz-focus','--mz-base'), focusedFieldBorder: pair('--mz-control-border','--mz-focus-surface'),
      focusedFieldMarker: pair('--mz-violet','--mz-focus-surface'), focusedFieldError: pair('--mz-form-error','--mz-focus-surface'),
      capsuleIcon: pair('--mz-secondary','--mz-soft-rail'), composerMarker: pair('--mz-violet','--mz-composer-focus-surface'),
      danger: pair('--mz-danger','--mz-danger-bg'),
      success: pair('--mz-success','--mz-success-bg'), warning: pair('--mz-warning','--mz-warning-bg'),
    };
  })()`);
  for (const [pair, ratio] of Object.entries(contrast)) {
    assert.ok(ratio >= (["fieldBorder", "focus", "focusedFieldBorder", "focusedFieldMarker", "composerMarker"].includes(pair) ? 3 : 4.5), `${pair} contrast: ${ratio}`);
  }
  metrics.accessibility = { reducedMotion: true, formLabels: true, mainHeadings: true, primaryTargetsCssPx: 44,
    reflowCssPx: 320, zoom: 2, zoomScreens: zoomScreens.map(screen => screen.id), contrast };

  const files = await readdir(join(dist, "assets"));
  for (const file of files) {
    const data = await readFile(join(dist, "assets", file));
    metrics.assets[file] = { bytes: data.length, gzip: gzipSync(data).length };
  }
  const index = Object.entries(metrics.assets).find(([name]) => /^index-.*\.js$/.test(name));
  const css = Object.entries(metrics.assets).find(([name]) => /^index-.*\.css$/.test(name));
  const budget = entryBudgets(site);
  assert.ok(index && index[1].gzip <= budget.js, `${site} first route JS gzip budget: ${index?.[1].gzip ?? "missing"} bytes / ${budget.js}`);
  assert.ok(css && css[1].gzip <= budget.css, `${site} first route CSS gzip budget: ${css?.[1].gzip ?? "missing"} bytes / ${budget.css}`);
  const fonts = Object.entries(metrics.assets).filter(([name]) => name.endsWith(".woff2"));
  assert.ok(fonts.reduce((sum, [, asset]) => sum + asset.bytes, 0) <= 90 * 1024, "Font budget");

  await viewport(390, 844);
  await send("Network.setCacheDisabled", { cacheDisabled: true });
  await send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await send("Network.emulateNetworkConditions", { offline: false, latency: 150,
    downloadThroughput: 200_000, uploadThroughput: 94_000, connectionType: "cellular4g" });
  for (const screen of screens.filter(item => item.measure)) {
    const samples = [];
    for (let pass = 0; pass < 3; pass++) {
      await visit(screen);
      await delay(500);
      samples.push(await evaluate(`({
        ...window.__mztMetrics,
        scriptEncodedBytes: performance.getEntriesByType("resource").filter(entry => new URL(entry.name).pathname.endsWith(".js")).reduce((size, entry) => size + entry.encodedBodySize, 0),
        transferBytes: performance.getEntriesByType("resource").reduce((size, entry) => size + entry.transferSize, 0)
          + performance.getEntriesByType("navigation")[0].transferSize
      })`));
    }
    samples.sort((a, b) => (a.lcp ?? Infinity) - (b.lcp ?? Infinity));
    const median = { ...samples[1], cls: samples.map(sample => sample.cls).sort((a, b) => a - b)[1],
      cumulativeLayoutShift: samples.map(sample => sample.cumulativeLayoutShift).sort((a, b) => a - b)[1] };
    metrics.performance.push({ screen: screen.id, median, samples });
    console.log(`${site} ${screen.id}: median LCP ${median.lcp}ms, CLS ${median.cls.toFixed(4)}, cumulative shifts ${median.cumulativeLayoutShift.toFixed(4)}, JS ${median.scriptEncodedBytes} bytes`);
    // Keep evidence even for non-gating routes. Only geometry metadata, no text or credentials.
    if (median.cls > 0.1) console.log(`${site} ${screen.id}: CLS review: ${JSON.stringify(samples.map(sample => ({cls:sample.cls,shifts:sample.layoutShifts})))}`);
  }
  await send("Emulation.setCPUThrottlingRate", { rate: 1 });
  await send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await writeFile(join(output, "qa.json"), JSON.stringify(metrics, null, 2) + "\n");
  if (site === "web") {
    const dashboard = metrics.performance.find(result => result.screen === "dashboard");
    assert.ok(dashboard && dashboard.median.cls <= 0.05, `Client dashboard CLS regression budget exceeded: ${JSON.stringify(dashboard)}`);
    for (const id of ["login", "oauth-login"]) {
      const login = metrics.performance.find(result => result.screen === id);
      assert.ok(login && login.median.cls <= 0.1, `Client ${id} CLS budget exceeded: ${JSON.stringify(login)}`);
    }
  }
  assert.equal(metrics.responsive.length, screens.length * viewports.length, "Full responsive matrix retained");
  if (site === "admin") {
    assert.equal(screens.filter(screen=>screen.listActions).length,27,"All 26 List sites plus nested finance attempt variant must remain in the action matrix");
    assert.equal(metrics.listActions.length,27*viewports.length,"Full List action matrix retained");
    console.log(`Admin RF-02D: ${metrics.listActions.length} scoped action checks across 26 List sites plus finance variant`);
  }
  assert.equal(metrics.screenshots.count, captureScreenshots ? screens.length * snapshotWidths.length : 0, "Screenshot mode evidence count");
  assert.equal(metrics.screenshots.supplemental.length,captureScreenshots?screens.filter(s=>s.captureEnd).length*3:0,"Supplemental form-end evidence count");
  assert.equal(metrics.screenshots.expandedSessions.length,captureScreenshots && site==="admin"?6:0,"Expanded administrative session evidence count");
  if(metrics.screenshots.expandedSessions.length){
    await writeFile(join(output,"SESSION-EXPANDED.md"),"# Expanded session records\n\n"+metrics.screenshots.expandedSessions.map(x=>`- [${x.screen} · ${x.width}px](${x.file})`).join("\n")+"\n");
    console.log(site+": "+metrics.screenshots.expandedSessions.length+" expanded session screenshots");
  }
  if(metrics.screenshots.supplemental.length){
    await writeFile(join(output,"FORM-ENDS.md"),"# Supplemental form ends\n\n"+metrics.screenshots.supplemental.map(x=>`- [${x.screen} · ${x.width}px](${x.file})`).join("\n")+"\n");
    console.log(site+": "+metrics.screenshots.supplemental.length+" supplemental form-end screenshots");
  }
  console.log(`${site}: ${metrics.responsive.length} viewport checks; ${metrics.screenshots.count} screenshots; QA and performance evidence in ${output}`);
}
