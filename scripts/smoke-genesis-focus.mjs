import assert from "node:assert/strict";

// Real native focus, no synthetic animation state or override of validation.
// A route's heading-focus effect can run after its form is first visible.
export async function focusGenesisField({ evaluate, until }, selector) {
  const field = "document.querySelector(" + JSON.stringify(selector) + ")";
  const state = `(()=>{const e=${field};if(!e)return null;const s=getComputedStyle(e);return {
    focused:document.activeElement===e,activeTag:document.activeElement?.tagName,activeName:document.activeElement?.getAttribute("name"),
    visible:e.checkVisibility(),inert:Boolean(e.closest("[inert]")),disabled:e.disabled,readonly:e.readOnly,
    invalid:e.getAttribute("aria-invalid"),userInvalid:e.matches(":user-invalid"),
    projectReduced:document.documentElement.hasAttribute("data-mzt-reduce-motion"),
    systemReduced:matchMedia("(prefers-reduced-motion: reduce)").matches,forcedColors:matchMedia("(forced-colors: active)").matches,
    gradientSupport:CSS.supports("background","conic-gradient(from 0deg, transparent, white)"),
    inScope:Boolean(e.closest(".mz-signature-panel")&&e.closest(".auth-form,.admin-signin form")),
    animation:s.animationName,duration:s.animationDuration,iterations:s.animationIterationCount,
    gradient:s.backgroundImage.includes("conic-gradient"),running:e.getAnimations().some(a=>a.playState==="running")
  };})()`;
  try {
    await until(`(()=>{const e=${field};if(!e?.checkVisibility()||e.disabled||e.closest("[inert]"))return false;
      if(document.activeElement!==e)e.focus();return document.activeElement===e;})()`);
    // Reacquire only real native focus if the pending route heading effect
    // has taken it back. Never change validity, motion settings or CSS.
    await until(`(()=>{const e=${field};if(!e?.checkVisibility()||e.disabled||e.closest("[inert]"))return false;
      if(document.activeElement!==e)e.focus();
      const s=getComputedStyle(e);return document.activeElement===e&&s.animationName==="mz-genesis-focus-turn"&&e.getAnimations().some(a=>a.playState==="running");})()`);
    const observed=await evaluate(state);
    assert.ok(observed.focused&&observed.gradient&&observed.duration==="3s"&&observed.iterations==="1"&&observed.running,
      "Native focused field has the actual bounded Genesis animation");
  } catch(error) {
    console.error("FE-04 Genesis focus diagnostics",selector,await evaluate(state));
    throw error;
  }
}
