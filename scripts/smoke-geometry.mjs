import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { launchChromium } from "./smoke-chromium.mjs";

const css = await readFile(new URL("../packages/ui/src/geometry/geometry.css", import.meta.url), "utf8");
const lab = await readFile(new URL("../docs/design/MF-02B_GEOMETRY_LAB.html", import.meta.url), "utf8");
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
  const compatible = await evaluate('CSS.supports("clip-path", "polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%)")');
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
    assert.ok(state.shapes.every(([fill,ring])=>supported ? fill.startsWith("shape(")&&ring.startsWith("shape(evenodd") : compatible ? fill.startsWith("polygon(")&&ring.startsWith("polygon(evenodd") : fill==="none"&&ring==="none"));
    results.push({width,dpr,supported});
    if (output && process.env.MZT_CAPTURE_SCREENSHOTS !== "false" && width===768 && dpr===1) {
      const {data}=await send("Page.captureScreenshot",{format:"png",captureBeyondViewport:false});
      await writeFile(join(output,"geometry-lab.png"),Buffer.from(data,"base64"));
    }
  }
  // Exercise the real fallback stylesheet with shape support disabled, not a spoofed user agent.
  assert.ok(compatible, "Chromium supports compatible polygon contours");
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
    assert.ok(state.shapes.every(([fill,ring,root])=>fill.startsWith("polygon(")&&ring.startsWith("polygon(evenodd")&&root==="none"));
    fallbackResults.push({width,dpr});
    if (output && process.env.MZT_CAPTURE_SCREENSHOTS !== "false" && width===390 && dpr===2) {
      const {data}=await send("Page.captureScreenshot",{format:"png",captureBeyondViewport:false});
      await writeFile(join(output,"geometry-compatible.png"),Buffer.from(data,"base64"));
    }
  }
  await send("Emulation.setEmulatedMedia",{features:[{name:"forced-colors",value:"active"}]});
  assert.equal(await evaluate('getComputedStyle(document.querySelector(".sample[data-mzt-geometry=cipher-duo]"),"::before").content'),"none");
  if (output) await writeFile(join(output,"qa.json"),JSON.stringify({results,fallbackResults,forcedColorsFallback:true},null,2));
  console.log("MZT Geometry: 12 modern + 12 compatible viewport/DPR combinations; forced-colors fallback; shape support:",supported);
} finally {
  browser?.ws.close();
  await browser?.close();
  // Chromium child processes can finish writing after the browser process exits.
  // Match the existing account/admin cleanup policy; persistent errors still fail CI.
  await rm(profile,{recursive:true,force:true,maxRetries:8,retryDelay:100});
}
