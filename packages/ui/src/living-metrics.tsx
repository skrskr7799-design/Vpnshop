import { useLayoutEffect, useRef } from "react";

export const metricCount = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

/** Bounded interpolation between two confirmed counts; no initial count-up. */
export function interpolateMetric(from: number, to: number, fraction: number): number {
  if (fraction <= 0) return from;
  if (fraction >= 1) return to;
  const eased = 1 - (1 - fraction) ** 3;
  return Math.max(Math.min(from, to), Math.min(Math.max(from, to), Math.round(from + (to - from) * eased)));
}

/** Only mount for a fresh safe count with a comparable scope. The accessible
 * value is always the actual observation; only the decorative text moves. */
export function LivingMetric({ value, format }: { value: number; format: (value: number) => string }) {
  const visual = useRef<HTMLSpanElement>(null);
  const previous = useRef(value);
  useLayoutEffect(() => {
    const from = previous.current;
    previous.current = value;
    const node = visual.current;
    if (!node) return;
    const final = format(value);
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const motionAllowed = () => !reduced.matches && !document.documentElement.hasAttribute("data-mzt-reduce-motion") && document.visibilityState === "visible" && !window.matchMedia("(forced-colors: active)").matches;
    const paint = (text: string) => {
      // Assigning the same textContent still replaces the DOM text node.
      if (node.textContent !== text) node.textContent = text;
    };
    const rect = node.getBoundingClientRect();
    paint(final);
    if (from === value || !metricCount(from) || !metricCount(value) || !motionAllowed() ||
      rect.bottom <= 0 || rect.top >= window.innerHeight || rect.right <= 0 || rect.left >= window.innerWidth) return;
    let frame = 0;
    let active = true;
    const start = performance.now();
    const duration = 280;
    paint(format(from));
    const visibility = () => { if (document.visibilityState !== "visible") finish(); };
    const stop = () => {
      if (!active) return;
      active = false;
      cancelAnimationFrame(frame);
      document.removeEventListener("visibilitychange", visibility);
      reduced.removeEventListener("change", finish);
    };
    const finish = () => {
      if (!active) return;
      stop();
      paint(final);
    };
    const step = (now: number) => {
      if (!active) return;
      if (!motionAllowed()) { finish(); return; }
      const progress = Math.min(1, Math.max(0, (now - start) / duration));
      if (progress >= 1) { finish(); return; }
      paint(format(interpolateMetric(from, value, progress)));
      frame = requestAnimationFrame(step);
    };
    document.addEventListener("visibilitychange", visibility);
    reduced.addEventListener("change", finish);
    frame = requestAnimationFrame(step);
    // On a new committed value, its own layout effect paints the new result.
    // Do not write a stale final value during cleanup or after unmount.
    return stop;
  }, [value, format]);
  return <span className="mz-living-metric" data-metric-value={value}>
    <span className="mz-visually-hidden mz-metric-actual">{format(value)}</span>
    <span className="mz-metric-animated" ref={visual} aria-hidden="true">{format(value)}</span>
  </span>;
}
