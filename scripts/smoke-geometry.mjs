import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { launchChromium } from "./smoke-chromium.mjs";

const css = await readFile(new URL("../packages/ui/src/geometry/geometry.css", import.meta.url), "utf8");
const lab = await readFile(new URL("../docs/design/MF-02B_GEOMETRY_LAB.html", import.meta.url), "utf8");
const sharedCss = (await readFile(new URL("../packages/ui/src/style.css", import.meta.url), "utf8")).replace('@import "./geometry/geometry.css";', "");
const deckCss = await readFile(new URL("../packages/ui/src/mobile-command-deck.css", import.meta.url), "utf8");
const authCss = await readFile(new URL("../apps/web/src/components/AuthPage/AuthPage.css", import.meta.url), "utf8");
const html = lab.replace('<link rel="stylesheet" href="../../packages/ui/src/geometry/geometry.css">', "<style>" + css + "</style>");
const profile = await mkdtemp(join(tmpdir(), "mzt-geometry-"));
let browser;
try {
  browser = await launchChromium(profile);
  let id = 0;
  const requests = new Map();
  browser.ws.addEventListener("message", ({data}) => {
    const msg = JSON.parse(data);
    const request = requests.get(msg.id);
    if (request) {
      requests.delete(msg.id);
      if (msg.error) request.reject(new Error(JSON.stringify(msg.error)));
      else request.resolve(msg.result);
    }
  });
  function send(method, params = {}) {
    const next = ++id;
    return new Promise((resolve, reject) => {
      requests.set(next, {resolve, reject});
      browser.ws.send(JSON.stringify({id:next,method,params}));
    });
  }
  async function evaluate(expression) {
    const value = await send("Runtime.evaluate", {expression, returnByValue:true});
    assert.ok(!value.exceptionDetails, JSON.stringify(value.exceptionDetails));
    return value.result.value;
  }
  await send("Page.enable");
  const {frameTree} = await send("Page.getFrameTree");
  await send("Page.setDocumentContent", {frameId:frameTree.frame.id,html});
  const supported = await evaluate('CSS.supports("clip-path", "shape(evenodd from 0 0, line to 100% 0, line to 100% 100%, close, move to 10px 10px, line to 20px 10px, line to 20px 20px, close)")');
  const output = process.env.MZT_VISUAL_DIR ? join(process.env.MZT_VISUAL_DIR,"geometry") : undefined;
  if (output) await mkdir(output,{recursive:true});
  const results = [];
  for (const dpr of [1,2,3]) for (const width of [320,390,768,1440]) {
    await send("Emulation.setDeviceMetricsOverride",{width,height:1000,deviceScaleFactor:dpr,mobile:false});
    const state = await evaluate(`(() => ({
      overflow:document.documentElement.scrollWidth>innerWidth,
      shapes:[...document.querySelectorAll('[data-mzt-geometry="cipher-duo"],[data-mzt-geometry="cipher-quad"]')].filter(e=>!e.hasAttribute("data-mzt-geometry-small")).map(e=>[getComputedStyle(e,"::before").clipPath,getComputedStyle(e,"::after").clipPath]),
      small:getComputedStyle(document.querySelector("[data-mzt-geometry-small]"),"::before").content,
      rootClip:getComputedStyle(document.querySelector(".sample[data-mzt-geometry=cipher-duo]")).clipPath
    }))()`);
    assert.equal(state.overflow,false);
    assert.equal(state.small,"none");
    assert.equal(state.rootClip,"none");
    assert.equal(state.shapes.length,4);
    assert.ok(state.shapes.every(([fill,ring])=>supported ? fill.startsWith("shape(")&&ring.startsWith("shape(evenodd") : fill==="none"&&ring==="none"));
    results.push({width,dpr,supported});
    if (output && process.env.MZT_CAPTURE_SCREENSHOTS !== "false" && width===768 && dpr===1) {
      const {data}=await send("Page.captureScreenshot",{format:"png",captureBeyondViewport:false});
      await writeFile(join(output,"geometry-lab.png"),Buffer.from(data,"base64"));
    }
  }
  // Exercise the real fallback stylesheet with shape support disabled, not a spoofed user agent.
  const fallbackCss = css.replace(/@supports \(clip-path: shape\([^\n]+\)\) \{/, "@supports (clip-path: invalid-geometry) {");
  assert.notEqual(fallbackCss, css);
  await send("Page.setDocumentContent", {frameId:frameTree.frame.id,html:lab.replace('<link rel="stylesheet" href="../../packages/ui/src/geometry/geometry.css">', "<style>"+fallbackCss+"</style>")});
  const fallbackResults = [];
  for (const dpr of [1,2,3]) for (const width of [320,390,768,1440]) {
    await send("Emulation.setDeviceMetricsOverride",{width,height:1000,deviceScaleFactor:dpr,mobile:false});
    const state = await evaluate(`(() => ({
      overflow:document.documentElement.scrollWidth>innerWidth,
      shapes:[...document.querySelectorAll('[data-mzt-geometry="cipher-duo"],[data-mzt-geometry="cipher-quad"]')].filter(e=>!e.hasAttribute("data-mzt-geometry-small")).map(e=>[getComputedStyle(e,"::before").clipPath,getComputedStyle(e,"::after").clipPath,getComputedStyle(e).clipPath]),
      small:getComputedStyle(document.querySelector("[data-mzt-geometry-small]"),"::before").content
    }))()`);
    assert.equal(state.overflow,false);
    assert.equal(state.small,"none");
    assert.equal(state.shapes.length,4);
    assert.ok(state.shapes.every(([fill,ring,root])=>fill==="none"&&ring==="none"&&root==="none"));
    fallbackResults.push({width,dpr});
    if (output && process.env.MZT_CAPTURE_SCREENSHOTS !== "false" && width===390 && dpr===2) {
      const {data}=await send("Page.captureScreenshot",{format:"png",captureBeyondViewport:false});
      await writeFile(join(output,"geometry-rounded-fallback.png"),Buffer.from(data,"base64"));
    }
  }
  await send("Page.setDocumentContent", {frameId:frameTree.frame.id,html});
  await send("Emulation.setEmulatedMedia",{features:[{name:"forced-colors",value:"active"}]});
  assert.equal(await evaluate('getComputedStyle(document.querySelector(".sample[data-mzt-geometry=cipher-duo]"),"::before").content'),"none");
  // CWA-03C: actual shared CSS, not a mock radius rule. Check family independence in
  // modern, no-shape and forced-colors modes, including ordinary component fallbacks.
  const fixtures = [
    ...["rounded","cipher-duo","cipher-quad"].flatMap(family=>["card","panel","dialog"].map(size=>({
      family,size,cls:size==="dialog"?"mz-dialog":"mz-card",expected:family==="rounded"?(size==="dialog"?22:18):(size==="card"?14:16)
    }))),
    ...[["control",14],["dense",10],["chip",12]].map(([size,expected])=>({family:"rounded",size,cls:"mz-card",expected})),
  ];
  const extra = [
    ['<button class="mz-button">Action</button>',14],
    ['<button class="mz-button mz-icon-button">Icon</button>',10],
    ['<input class="mz-control">',14],
    ['<span class="mz-badge">Chip</span>',12],
    ['<span class="mz-tooltip"><span role="tooltip">Tip</span></span>',16],
    ['<div class="auth-mode"><button class="auth-mode__item">Login</button></div>',18],
    ['<button class="auth-mode__item">Segment</button>',14],
    ['<div class="mz-dialog mz-bottom-sheet" data-mzt-geometry="rounded" data-mzt-geometry-size="dialog">Sheet</div>',26],
    ['<div class="mz-tabs"><button aria-selected="true">Segment</button></div>',18],
    ['<details class="mz-disclosure mz-disclosure--menu" open><summary class="mz-disclosure-trigger">Actions</summary><div class="mz-disclosure-reveal"><div class="mz-disclosure-content"><button class="mz-button">Refresh</button></div></div></details>',16],
    ['<div class="mz-dialog mz-drawer">Drawer</div>',0],
    ['<div class="mz-command-deck-root"><div class="mz-command-deck"><nav class="mz-deck-bar"><button class="mz-deck-quick">Nav</button></nav></div></div>',27],
  ];
  const radiusEvidence=[];
  await send("Emulation.setDeviceMetricsOverride",{width:390,height:844,deviceScaleFactor:1,mobile:false});
  for (const [mode,geometryCss,forced] of [["modern",css,"none"],["fallback",fallbackCss,"none"],["forced-colors",css,"active"]]) {
    await send("Emulation.setEmulatedMedia",{features:[{name:"forced-colors",value:forced}]});
    const fixtureHtml=fixtures.map(({family,size,cls},i)=>'<div id="geo-'+i+'" class="'+cls+'" data-mzt-geometry="'+family+'" data-mzt-geometry-size="'+size+'">Geometry</div>').join("");
    const extraHtml=extra.map(([html],i)=>'<div id="extra-'+i+'">'+html+'</div>').join("");
    await send("Page.setDocumentContent",{frameId:frameTree.frame.id,html:'<!doctype html><style>'+geometryCss+sharedCss+deckCss+authCss+'</style>'+fixtureHtml+extraHtml});
    const actual=await evaluate(`(() => Array.from({length:${fixtures.length}},(_,i)=>{
      const e=document.getElementById("geo-"+i),s=getComputedStyle(e);
      return {radius:s.borderTopLeftRadius,paintRadius:s.getPropertyValue("--mg-radius").trim(),cut:s.getPropertyValue("--mg-cut").trim(),transition:s.getPropertyValue("--mg-transition").trim(),stroke:s.getPropertyValue("--mg-stroke").trim()};
    }))()`);
    assert.deepEqual(actual,fixtures.map(({expected})=>({radius:expected+"px",paintRadius:expected+"px",cut:"20px",transition:"6px",stroke:"1px"})),mode+" geometry roles");
    const extras=await evaluate(`(() => Array.from({length:${extra.length}},(_,i)=>{
      const host=document.getElementById("extra-"+i);
      const e=host.querySelector('[role=tooltip],.mz-command-deck,.mz-disclosure--menu .mz-disclosure-content')||host.firstElementChild;
      return getComputedStyle(e).borderTopLeftRadius;
    }))()`);
    assert.deepEqual(extras,extra.map(([,expected])=>expected+"px"),mode+" shared controls");
    assert.equal(await evaluate('getComputedStyle(document.querySelector(".mz-deck-quick")).borderTopLeftRadius'),"19px");
    assert.equal(await evaluate('getComputedStyle(document.querySelector(".mz-tabs button")).borderTopLeftRadius'),"14px");
    assert.equal(await evaluate('getComputedStyle(document.querySelector(".mz-bottom-sheet")).borderBottomLeftRadius'),"0px");
    radiusEvidence.push({mode,roles:actual,controls:extras,navigationInner:"19px"});
  }
  if (output) await writeFile(join(output,"qa.json"),JSON.stringify({results,fallbackResults,forcedColorsFallback:true,radiusEvidence},null,2));
  console.log("MZT Geometry: 12 modern + 12 rounded fallback viewport/DPR combinations; forced-colors fallback; shape support:",supported);
} finally {
  browser?.ws.close();
  await browser?.close();
  // Chromium child processes can finish writing after the browser process exits.
  // Match the existing account/admin cleanup policy; persistent errors still fail CI.
  await rm(profile,{recursive:true,force:true,maxRetries:8,retryDelay:100});
}
