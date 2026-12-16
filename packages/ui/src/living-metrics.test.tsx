import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { interpolateMetric, LivingMetric, metricCount } from "./living-metrics";
describe("Living Metrics — confirmed counts", () => {
  it("accepts exact nonnegative safe integers only", () => {
    for (const value of [0, 18, Number.MAX_SAFE_INTEGER]) expect(metricCount(value)).toBe(true);
    for (const value of [null, undefined, "18", -1, 1.5, Infinity, NaN, Number.MAX_SAFE_INTEGER + 1]) expect(metricCount(value)).toBe(false);
  });
  it.each([[18, 33], [33, 12], [0, 1], [1, 0], [9, 9], [Number.MAX_SAFE_INTEGER, 0]])("interpolates %s to %s monotonically without overshoot", (from, to) => {
    const values = Array.from({ length: 21 }, (_, i) => interpolateMetric(from, to, i / 20));
    expect(values[0]).toBe(from);
    expect(values[20]).toBe(to);
    expect(values.every(v => Number.isSafeInteger(v) && v >= Math.min(from, to) && v <= Math.max(from, to))).toBe(true);
    expect(values.every((v, i) => i === 0 || (to >= from ? v >= values[i-1]! : v <= values[i-1]!))).toBe(true);
  });
  it("initially renders the real count and exposes it separately from decorative text", () => {
    const html = renderToStaticMarkup(<LivingMetric value={18} format={String} />);
    expect(html).toContain('data-metric-value="18"');
    expect(html).toContain('class="mz-visually-hidden mz-metric-actual">18');
    expect(html).toContain('aria-hidden="true">18');
    expect(html).not.toMatch(/progressbar|aria-live/);
  });
});
