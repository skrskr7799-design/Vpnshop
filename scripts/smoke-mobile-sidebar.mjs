import assert from "node:assert/strict";

// Exercise the real navigation in both built applications, including short viewports.
export async function verifyMobileSidebar({ send, evaluate, until, rail, main }) {
  const trigger = 'button[aria-label="Открыть меню"]';
  const dialog = ".mz-mobile-sidebar[open]";
  const open = async () => {
    await evaluate(`(() => { const button = document.querySelector(${JSON.stringify(trigger)}); button.focus(); button.click(); })()`);
    await until(`Boolean(document.querySelector(${JSON.stringify(dialog)}))`);
  };
  const close = async () => {
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await until(`!document.querySelector(${JSON.stringify(dialog)}) && document.activeElement === document.querySelector(${JSON.stringify(trigger)})`);
  };
  for (const [width, height] of [[320,800],[375,800],[430,440],[768,900]]) {
    await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: true });
    await open();
    await until(`(() => {
      const node = document.querySelector(${JSON.stringify(dialog)});
      if (!node) return false;
      const r = node.getBoundingClientRect(), body = node.querySelector(".mz-dialog-body");
      const button = node.querySelector('button[aria-label="Закрыть"]');
      const b = button.getBoundingClientRect();
      return r.left >= 10 && r.left <= 20 && r.top >= 10 && r.width <= 289
        && r.right <= innerWidth - 10 && r.bottom <= innerHeight - 10
        && body.clientHeight <= innerHeight - 20 && b.width >= 44 && b.height >= 44
        && [...node.querySelectorAll("nav a")].every(link => link.getBoundingClientRect().height >= 44);
    })()`);
    assert.ok(await evaluate(`document.activeElement === document.querySelector(${JSON.stringify(dialog)} + " .mz-dialog-header h2")`), "Sidebar opens on its heading rather than a highlighted close button");
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
    await until(`(() => { const node = document.activeElement; return node?.getAttribute("aria-label") === "Закрыть" && node.matches(":focus-visible") && getComputedStyle(node).outlineStyle !== "none"; })()`);
    await close();
    await until("document.documentElement.scrollWidth <= innerWidth");
  }
  await send("Emulation.setDeviceMetricsOverride", { width: 375, height: 800, deviceScaleFactor: 1, mobile: true });
  await open();
  // A real backdrop pointer click dismisses navigation, unlike confirmation dialogs.
  await send("Input.dispatchMouseEvent", { type: "mousePressed", x: 365, y: 40, button: "left", clickCount: 1 });
  await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: 365, y: 40, button: "left", clickCount: 1 });
  await until(`!document.querySelector(${JSON.stringify(dialog)}) && document.activeElement === document.querySelector(${JSON.stringify(trigger)})`);
  await open();
  await send("Emulation.setDeviceMetricsOverride", { width: 1024, height: 800, deviceScaleFactor: 1, mobile: false });
  await until(`!document.querySelector(${JSON.stringify(dialog)}) && document.querySelector(${JSON.stringify(rail)}).checkVisibility() && !document.querySelector(".mz-mobile-nav").checkVisibility()`);
  await send("Emulation.setDeviceMetricsOverride", { width: 360, height: 800, deviceScaleFactor: 1, mobile: true });
  await until(`document.querySelector(${JSON.stringify(trigger)}).checkVisibility() && !document.querySelector(${JSON.stringify(rail)}).checkVisibility()`);
  assert.ok(await evaluate(`(() => {
    const landmark = document.querySelector(${JSON.stringify(main)});
    landmark.focus({preventScroll:true});
    return getComputedStyle(landmark).outlineStyle === "none";
  })()`), "No viewport-spanning landmark focus outline");
  // Switch to actual keyboard modality before testing :focus-visible.
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
  await evaluate(`document.querySelector(${JSON.stringify(trigger)}).focus()`);
  assert.ok(await evaluate(`(() => { const button = document.querySelector(${JSON.stringify(trigger)});
    return button.matches(":focus-visible") && getComputedStyle(button).outlineStyle !== "none";
  })()`), "Interactive keyboard focus remains visible");
  console.log("MZT mobile sidebar: left inset, bounded scroll, 44px controls, Escape/backdrop/focus and desktop resize passed");
}

// Assert real route selection drives the shared rail; no synthetic click-only state.
export async function verifyMobileNavMotion({ evaluate, until, send }, href) {
  await until(`(() => {
    const rail = document.querySelector(".mz-mobile-nav"), active = rail?.querySelector("a[aria-current=page]");
    return rail?.dataset.motionReady === "true" && active?.getAttribute("href") === ${JSON.stringify(href)}
      && parseFloat(rail.style.getPropertyValue("--mz-nav-x")) === active.offsetLeft
      && parseFloat(rail.style.getPropertyValue("--mz-nav-width")) === active.offsetWidth;
  })()`);
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  assert.ok(await evaluate('parseFloat(getComputedStyle(document.querySelector(".mz-mobile-nav"), "::before").transitionDuration) <= .001'));
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });
}

// RF-03N: used by the migrated shell; legacy client tests remain until its migration.
export async function verifyMobileCommandDeck({send,evaluate,until,rail,main}){
  const settled=()=>until('(()=>{const d=document.querySelector(".mz-command-deck"),c=d?.querySelector(".mz-deck-clip"),b=d?.querySelector(".mz-deck-bar");return Boolean(c&&b&& ![...d.getAnimations(),...c.getAnimations(),...b.getAnimations({subtree:true})].some(a=>a.playState==="running"||a.pending));})()');
  const formaState=()=>evaluate(`(()=>{const d=document.querySelector(".mz-command-deck"),bar=d.querySelector(".mz-deck-bar"),r=d.getBoundingClientRect(),b=bar.getBoundingClientRect(),items=[...bar.children];return {
    frame:r.width,centered:Math.abs(r.left+r.right-innerWidth)<=2,contained:r.left>=0&&r.right<=innerWidth,
    outer:getComputedStyle(d).borderTopLeftRadius,barHeight:b.height,
    items:items.map(x=>{const s=getComputedStyle(x),l=x.querySelector(".mz-deck-label"),ls=getComputedStyle(l),a=x.getBoundingClientRect();return {
      name:x.getAttribute("aria-label"),featured:x.dataset.featured==="true",more:x.classList.contains("mz-deck-more"),width:a.width,height:a.height,
      radius:s.borderTopLeftRadius,labelVisible:ls.opacity==="1"&&l.offsetWidth>0,labelHidden:ls.opacity==="0"&&l.offsetWidth===0,
      fits:l.scrollWidth<=l.clientWidth+1,contained:a.left>=b.left&&a.right<=b.right,transition:s.transitionProperty.includes("flex-basis")
    };})
  };})()`);
  const checkForma=(state,open,width)=>{
    assert.ok(state.centered&&state.contained&&state.frame<width&&state.outer==="27px"&&state.barHeight===73,"Forma floating frame "+JSON.stringify(state));
    const active=state.items.filter(x=>x.featured);
    assert.equal(active.length,1,"Exactly one featured item");
    assert.equal(active[0].more,open,"More owns the featured state only while menu is open in this scenario");
    assert.ok(state.items.every(x=>x.name&&x.width>=44&&x.height===54&&x.radius==="19px"&&x.contained&&x.transition&&(x.featured?x.labelVisible&&x.fits:x.labelHidden)),"Forma icon/label geometry "+JSON.stringify(state));
    assert.ok(state.items.filter(x=>!x.featured).every(x=>active[0].width>x.width),"Featured item expands horizontally");
  };
  const checkMorph=async(open)=>{
    const state=await evaluate(`(()=>{const svg=document.querySelector(".mz-deck-morph"),arms=[...svg.querySelectorAll(".mz-deck-morph-arm")],center=svg.querySelector(".mz-deck-morph-center"),r=svg.getBoundingClientRect();return {same:svg===window.__deckMorph,hidden:svg.getAttribute("aria-hidden"),size:[r.width,r.height],paths:arms.map(p=>p.getAttribute("d")),lengths:arms.map(p=>p.getAttribute("pathLength")),stroke:getComputedStyle(svg).strokeWidth,center:Number(getComputedStyle(center).opacity),arms:arms.map(p=>{const s=getComputedStyle(p);return {dash:parseFloat(s.strokeDasharray),offset:parseFloat(s.strokeDashoffset),x:s.transform==="none"?0:new DOMMatrix(s.transform).m41};})};})()`);
    assert.ok(state.same&&state.hidden==="true"&&state.size.every(n=>n===22)&&parseFloat(state.stroke)===1.5,"Persistent Atelier morph slot "+JSON.stringify(state));
    assert.deepEqual(state.paths,["M6 6 18 18","M18 6 6 18"]);
    assert.deepEqual(state.lengths,["100","100"]);
    assert.equal(state.center,open?0:1);
    state.arms.forEach((arm,i)=>{
      assert.ok(Math.abs(arm.dash-(open?100:.06))<.01&&Math.abs(arm.offset-(open?0:-49.97))<.01&&Math.abs(arm.x-(open?0:i===0?-7:7))<.01,"Morph endpoints "+JSON.stringify(state));
    });
  };
  // Sample every rendered frame, including opening and closing, not merely final coordinates.
  const startFrames=()=>evaluate(`(()=>{const d=document.querySelector(".mz-command-deck"),b=d.querySelector(".mz-deck-bar"),r=b.getBoundingClientRect(),base=[r.top,r.bottom,r.left,r.right];const arm=b.querySelector(".mz-deck-morph-arm");const run={active:true,frames:0,drift:0,maxHeight:0,morphIntermediate:0};window.__deckFrames=run;function sample(){const r=b.getBoundingClientRect();const dash=parseFloat(getComputedStyle(arm).strokeDasharray);if(dash>.1&&dash<99.9)run.morphIntermediate++;run.frames++;run.drift=Math.max(run.drift,...[r.top,r.bottom,r.left,r.right].map((v,i)=>Math.abs(v-base[i])));run.maxHeight=Math.max(run.maxHeight,d.getBoundingClientRect().height);if(run.active)requestAnimationFrame(sample);}sample();return true;})()`);
  const finishFrames=()=>evaluate('(()=>{const run=window.__deckFrames;run.active=false;return {frames:run.frames,drift:run.drift,maxHeight:run.maxHeight,morphIntermediate:run.morphIntermediate};})()');
  const key=async(key,code=key,windowsVirtualKeyCode=key==="Escape"?27:9,modifiers=0)=>{
    await send("Input.dispatchKeyEvent",{type:"keyDown",key,code,windowsVirtualKeyCode,modifiers});
    await send("Input.dispatchKeyEvent",{type:"keyUp",key,code,windowsVirtualKeyCode,modifiers});
  };
  const open=async()=>{
    await until('Boolean(document.querySelector(".mz-deck-more")?.checkVisibility())');
    await evaluate('document.querySelector(".mz-deck-more").focus();document.querySelector(".mz-deck-more").click()');
    await until('document.querySelector(".mz-command-deck")?.dataset.open==="true"');
  };
  const closed=async()=>until('document.querySelector(".mz-command-deck")?.dataset.open==="false"&&!document.querySelector("main").closest("[inert]")');
  for(const [width,height] of [[320,800],[375,800],[430,440],[768,900]]){
    await send("Emulation.setDeviceMetricsOverride",{width,height,deviceScaleFactor:1,mobile:true});
    await until('Boolean(document.querySelector(".mz-deck-bar")?.checkVisibility())');
    await settled();
    checkForma(await formaState(),false,width);
    // CDP Runtime.evaluate returns by value: keep the DOM identity in the page,
    // but return a primitive instead of attempting to serialize the SVG node.
    assert.equal(await evaluate('(()=>{window.__deckMorph=document.querySelector(".mz-deck-morph");return Boolean(window.__deckMorph);})()'),true);
    await checkMorph(false);
    const before=await evaluate('(()=>{const r=document.querySelector(".mz-deck-bar").getBoundingClientRect();return {top:r.top,bottom:r.bottom,left:r.left,right:r.right};})()');
    await startFrames();
    await open();
    await until('(()=>{const d=document.querySelector(".mz-command-deck"),s=d.querySelector(".mz-deck-scroll"),r=d.getBoundingClientRect();return r.height>120&&r.height<=innerHeight*.85+1&&s.clientHeight>0&&getComputedStyle(s).opacity==="1";})()');
    await settled();
    checkForma(await formaState(),true,width);
    await checkMorph(true);
    const state=await evaluate('(()=>{const d=document.querySelector(".mz-command-deck"),b=d.querySelector(".mz-deck-bar").getBoundingClientRect(),r=d.getBoundingClientRect(),s=d.querySelector(".mz-deck-scroll");return {top:b.top,bottom:b.bottom,left:b.left,right:b.right,height:r.height,viewport:innerHeight,targets:[...d.querySelectorAll("a,button")].every(x=>x.offsetWidth>=44&&x.offsetHeight>=44),scroll:s.scrollHeight>=s.clientHeight,active:d.querySelectorAll("a[aria-current=page]").length,inert:Boolean(document.querySelector("main").closest("[inert]")),burger:Boolean(document.querySelector(".mz-mobile-menu"))};})()');
    for(const edge of ["top","bottom","left","right"])assert.ok(Math.abs(before[edge]-state[edge])<=1,"Deck base stays fixed at "+width+" "+edge+" "+JSON.stringify({before,state}));
    assert.ok(state.targets&&state.scroll&&state.inert&&!state.burger&&state.active===2,"Deck targets, active links and inert background at "+width+": "+JSON.stringify(state));
    assert.ok(await evaluate('document.activeElement===document.querySelector(".mz-deck-heading h2")'),"Deck opens with heading focus");
    assert.ok(await evaluate('(()=>{const d=document.querySelector(".mz-command-deck"),b=d.querySelector(".mz-deck-more"),c=d.querySelector(".mz-deck-clip");return d.getAttribute("role")==="dialog"&&d.getAttribute("aria-modal")==="true"&&document.getElementById(d.getAttribute("aria-labelledby"))===d.querySelector("h2")&&document.getElementById(b.getAttribute("aria-controls"))===c&&!c.inert;})()'),"Deck modal semantics and controlled body");
    if(height===440){
      assert.ok(await evaluate('(()=>{const s=document.querySelector(".mz-deck-scroll");return s.scrollHeight>s.clientHeight+1;})()'),"Short viewport has genuine internal scrolling");
      await evaluate('document.querySelector(".mz-deck-scroll").scrollTo({top:100000,behavior:"instant"})');
      await until('document.querySelector(".mz-deck-clip").dataset.top==="true"&&document.querySelector(".mz-deck-clip").dataset.bottom==="false"');
      await evaluate('document.querySelector(".mz-deck-scroll").scrollTo({top:0,behavior:"instant"})');
      await until('document.querySelector(".mz-deck-clip").dataset.top==="false"&&document.querySelector(".mz-deck-clip").dataset.bottom==="true"');
    }
    await key("Tab");
    await until('document.activeElement===document.querySelector(".mz-deck-grip")&&document.activeElement.matches(":focus-visible")');
    await key("Tab","Tab",9,8);
    await until('document.activeElement===document.querySelector(".mz-deck-more")');
    await key("Escape");
    await closed();
    await until('document.activeElement===document.querySelector(".mz-deck-more")&&document.querySelector(".mz-deck-clip").inert');
    await settled();
    checkForma(await formaState(),false,width);
    await checkMorph(false);
    const frames=await finishFrames();
    assert.ok(frames.morphIntermediate>0,"Real intermediate stroke geometry during deck motion "+JSON.stringify(frames));
    assert.ok(frames.frames>=2&&frames.drift<=1&&frames.maxHeight<=height*.85+1,"Deck frame-by-frame geometry at "+width+" "+JSON.stringify(frames));
    console.log("MZT deck geometry "+width+"x"+height+": "+JSON.stringify(frames));
  }
  await send("Emulation.setDeviceMetricsOverride",{width:375,height:800,deviceScaleFactor:1,mobile:true});
  await open();
  await send("Input.dispatchMouseEvent",{type:"mousePressed",x:3,y:25,button:"left",clickCount:1});
  await send("Input.dispatchMouseEvent",{type:"mouseReleased",x:3,y:25,button:"left",clickCount:1});
  await closed();
  await settled();
  await open();
  await settled();
  // A mobile drag must exercise touch pointer capture, not the CDP mouse
  // sequence (which can lose capture when leaving the grip in mobile mode).
  const grip=await evaluate('(()=>{const g=document.querySelector(".mz-deck-grip"),r=g.getBoundingClientRect();const x=Math.round((r.left+r.right)/2),y=Math.round((r.top+r.bottom)/2);return {x,y,hit:g.contains(document.elementFromPoint(x,y))};})()');
  assert.ok(grip.hit,"Drag starts on the real grip");
  await evaluate('(()=>{const g=document.querySelector(".mz-deck-grip"),trace=[];window.__deckTouchTrace=trace;for(const type of ["pointerdown","gotpointercapture","pointermove","pointerup","pointercancel"])g.addEventListener(type,e=>trace.push({type,pointerType:e.pointerType,y:e.clientY}),{passive:true});})()');
  await send("Emulation.setTouchEmulationEnabled",{enabled:true,maxTouchPoints:1});
  try {
    await send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[{x:grip.x,y:grip.y,id:0}]});
    await send("Input.dispatchTouchEvent",{type:"touchMove",touchPoints:[{x:grip.x,y:grip.y+24,id:0}]});
    await send("Input.dispatchTouchEvent",{type:"touchMove",touchPoints:[{x:grip.x,y:grip.y+60,id:0}]});
    await send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
    const trace=await evaluate("window.__deckTouchTrace");
    const down=trace.find(e=>e.type==="pointerdown"),up=trace.find(e=>e.type==="pointerup");
    assert.ok(down?.pointerType==="touch"&&up?.pointerType==="touch"&&up.y-down.y>=44&&trace.some(e=>e.type==="gotpointercapture")&&!trace.some(e=>e.type==="pointercancel"),"Captured touch drag on grip: "+JSON.stringify(trace));
    await closed();
    console.log("MZT deck touch gesture: "+JSON.stringify(trace));
  } finally {
    await send("Emulation.setTouchEmulationEnabled",{enabled:false});
  }
  await settled();
  await until('document.activeElement===document.querySelector(".mz-deck-more")&&document.querySelector(".mz-deck-clip").inert');
  await open();
  await send("Emulation.setDeviceMetricsOverride",{width:1024,height:800,deviceScaleFactor:1,mobile:false});
  await closed();
  await until("document.querySelector("+JSON.stringify(rail)+").checkVisibility()&&!document.querySelector('.mz-command-deck').checkVisibility()");
  await send("Emulation.setDeviceMetricsOverride",{width:360,height:800,deviceScaleFactor:1,mobile:true});
  await until("document.querySelector('.mz-deck-more').checkVisibility()&&!document.querySelector("+JSON.stringify(rail)+").checkVisibility()");
  assert.ok(await evaluate("(()=>{const m=document.querySelector("+JSON.stringify(main)+");m.focus({preventScroll:true});return getComputedStyle(m).outlineStyle==='none';})()"),"No full-screen focus outline");
  await key("Tab");
  await evaluate('document.querySelector(".mz-deck-more").focus()');
  assert.ok(await evaluate('document.activeElement.matches(":focus-visible")&&getComputedStyle(document.activeElement).outlineStyle!=="none"'),"Deck keyboard focus visible");
  await send("Emulation.setEmulatedMedia",{features:[{name:"prefers-reduced-motion",value:"reduce"}]});
  assert.ok(await evaluate('parseFloat(getComputedStyle(document.querySelector(".mz-deck-clip")).transitionDuration)<=.001'));
  assert.ok(await evaluate('[...document.querySelectorAll(".mz-deck-quick,.mz-deck-label,.mz-deck-morph path")].every(e=>getComputedStyle(e).transitionDuration.split(",").every(t=>parseFloat(t)<=.001))'),"Forma width/label/morph transitions respect reduced motion");
  await send("Emulation.setEmulatedMedia",{features:[{name:"prefers-reduced-motion",value:"no-preference"}]});
  console.log("MZT MobileCommandDeck: fixed base, short viewport scrolling/edge hints, 44px targets, active route, modal semantics, focus trap, Escape/backdrop/drag, desktop resize and reduced motion passed");
}
