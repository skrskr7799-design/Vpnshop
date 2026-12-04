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
