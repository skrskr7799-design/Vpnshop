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
    reduced,
    allowed: () => !reduced.matches && !document.documentElement.hasAttribute("data-mzt-reduce-motion") &&
      document.visibilityState === "visible" && !forcedColors.matches,
  };
}
