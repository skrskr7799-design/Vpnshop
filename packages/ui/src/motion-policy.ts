/** CSS owns the durations. Invalid or absent tokens fail closed to static UI. */
export function parseMotionDuration(value: string): number {
  const match = /^((?:\d+(?:\.\d+)?|\.\d+))(ms|s)$/.exec(value.trim());
  if (!match) return 0;
  const duration = Number(match[1]) * (match[2] === "s" ? 1000 : 1);
  return Number.isFinite(duration) && duration > 0 ? duration : 0;
}
export function metricMotionDuration(element: Element): number {
  return parseMotionDuration(getComputedStyle(element).getPropertyValue("--mz-motion-metrics"));
}

/** Only evaluated by bounded JS motion, never by CSS-only components. */
export function motionPreference() {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const forcedColors = window.matchMedia("(forced-colors: active)");
  return {
    reduced, forcedColors,
    allowed: () => !reduced.matches && !document.documentElement.hasAttribute("data-mzt-reduce-motion") &&
      document.visibilityState === "visible" && !forcedColors.matches,
  };
}

/** A subscription exists only for the lifetime of its consumer. It never
 * starts an animation or a polling timer. All four policy inputs are observed. */
export function observeMotionPreference(preference: ReturnType<typeof motionPreference>, change: () => void): () => void {
  const observer = new MutationObserver(change);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-mzt-reduce-motion"] });
  preference.reduced.addEventListener("change", change);
  preference.forcedColors.addEventListener("change", change);
  document.addEventListener("visibilitychange", change);
  return () => {
    observer.disconnect();
    preference.reduced.removeEventListener("change", change);
    preference.forcedColors.removeEventListener("change", change);
    document.removeEventListener("visibilitychange", change);
  };
}

/** An interaction or confirmed observation owns one finite RAF loop.
 * Returning false settles normally; policy interruption settles immediately.
 * Disposal cancels without painting a stale result. No listeners remain at rest.
 * Numerical trajectories and the accessible state are owned by the caller. */
export function runMotionFrames(step: (now: number) => boolean, settle: () => void,
  preference = motionPreference()): () => void {
  let active = true;
  let frame = 0;
  let unsubscribe: (() => void) | undefined;
  function cancel() {
    if (!active) return;
    active = false;
    cancelAnimationFrame(frame);
    unsubscribe?.();
  }
  function finish() {
    if (!active) return;
    cancel();
    settle();
  }
  function tick(now: number) {
    if (!active) return;
    if (!preference.allowed()) { finish(); return; }
    let again: boolean;
    try { again = step(now); } catch (error) { cancel(); throw error; }
    if (!again) finish();
    else if (active) frame = requestAnimationFrame(tick);
  }
  if (!preference.allowed()) finish();
  else {
    unsubscribe = observeMotionPreference(preference, () => { if (!preference.allowed()) finish(); });
    frame = requestAnimationFrame(tick);
  }
  return cancel;
}
