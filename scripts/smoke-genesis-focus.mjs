import assert from "node:assert/strict";

// Real native focus, no synthetic animation state or override of validation.
// A route's heading-focus effect can run after its form is first visible.
export async function focusGenesisField({ send, evaluate, until }, selector) {
  // Headless CDP can retain activeElement in an inactive document while
  // :focus is false. Model the foreground page for these native focus checks.
  await send("Page.bringToFront");
  await send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await until("document.hasFocus()");
  const field = "document.querySelector(" + JSON.stringify(selector) + ")";
  const state = `(()=>{const e=${field};if(!e)return null;const s=getComputedStyle(e);return {
    focused:document.activeElement===e,cssFocus:e.matches(":focus"),documentFocused:document.hasFocus(),visibility:document.visibilityState,activeTag:document.activeElement?.tagName,activeName:document.activeElement?.getAttribute("name"),
    visible:e.checkVisibility(),inert:Boolean(e.closest("[inert]")),disabled:e.disabled,readonly:e.readOnly,
    invalid:e.getAttribute("aria-invalid"),userInvalid:e.matches(":user-invalid"),
    projectReduced:document.documentElement.hasAttribute("data-mzt-reduce-motion"),
    systemReduced:matchMedia("(prefers-reduced-motion: reduce)").matches,forcedColors:matchMedia("(forced-colors: active)").matches,
    gradientSupport:CSS.supports("background","conic-gradient(from 0deg, transparent, white)"),
    inScope:Boolean(e.closest(".mz-signature-panel")&&e.closest('form[data-mzt-focus="genesis"]')),
    animation:s.animationName,duration:s.animationDuration,iterations:s.animationIterationCount,
    gradient:s.backgroundImage.includes("conic-gradient"),running:e.getAnimations().some(a=>a.playState==="running")
  };})()`;
  try {
    await until(`(()=>{const e=${field};if(!e?.checkVisibility()||e.disabled||e.closest("[inert]"))return false;
      if(document.activeElement!==e||!e.matches(":focus"))e.focus();return document.hasFocus()&&document.activeElement===e&&e.matches(":focus");})()`);
    // Reacquire only real native focus if the pending route heading effect
    // has taken it back. Never change validity, motion settings or CSS.
    await until(`(()=>{const e=${field};if(!e?.checkVisibility()||e.disabled||e.closest("[inert]"))return false;
      if(document.activeElement!==e||!e.matches(":focus"))e.focus();
      const s=getComputedStyle(e);return document.hasFocus()&&document.activeElement===e&&e.matches(":focus")&&s.animationName==="mz-genesis-focus-turn"&&e.getAnimations().some(a=>a.playState==="running");})()`);
    const observed=await evaluate(state);
    assert.ok(observed.focused&&observed.cssFocus&&observed.documentFocused&&observed.gradient&&observed.duration==="3s"&&observed.iterations==="1"&&observed.running,
      "Native focused field has the actual bounded Genesis animation");
  } catch(error) {
    console.error("FE-04 Genesis focus diagnostics",selector,await evaluate(state));
    // Inspect the real bundled CSSOM, not just the authored selector.
    console.error("FE-04 Genesis bundled stylesheet diagnostics",await evaluate(`(()=>{const e=${field},found=[];
      function walk(rules,conditions,source){for(const r of rules){
        if(r.selectorText&&r.cssText.includes("mz-genesis-focus")){let matches=false;try{matches=e?.matches(r.selectorText)??false;}catch{}found.push({source,selector:r.selectorText,matches,conditions,animation:r.style.animationName,background:r.style.backgroundImage});}
        else if(r.cssRules&&r.constructor.name!=="CSSKeyframesRule"){
          const condition=r.conditionText;let active=null;
          if(r.constructor.name==="CSSMediaRule")active=matchMedia(condition).matches;
          if(r.constructor.name==="CSSSupportsRule")active=CSS.supports(condition);
          walk(r.cssRules,[...conditions,{type:r.constructor.name,condition,active}],source);
        }
      }}
      const sheets=[...document.styleSheets].map(s=>{try{walk(s.cssRules,[],s.href);return {href:s.href,rules:s.cssRules.length};}catch{return {href:s.href,unreadable:true};}});
      return {sheets,found,focus:e?.matches(":focus"),classes:e?.className,forcedNone:matchMedia("(forced-colors: none)").matches};
    })()`));
    throw error;
  }
}

// Restore ordinary browser focus handling for the rest of the smoke suite.
export async function releaseGenesisFocus({ send }) {
  await send("Emulation.setFocusEmulationEnabled", { enabled: false });
  await send("Page.bringToFront");
}
