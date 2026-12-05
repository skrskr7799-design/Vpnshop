import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { statusToneTokens } from "./tokens";

const css = readFileSync(new URL("../style.css", import.meta.url), "utf8");
function literal(name) {
  const value = css.match(new RegExp("--" + name + ":\\s*(#[0-9a-fA-F]{6})\\b"))?.[1];
  if (!value) throw new Error("Missing literal token " + name);
  return value.toUpperCase();
}
function luminance(hex) {
  const channels = hex.slice(1).match(/../g).map(part => parseInt(part, 16) / 255)
    .map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4);
  return .2126 * channels[0] + .7152 * channels[1] + .0722 * channels[2];
}
function contrast(a, b) {
  const x = luminance(a), y = luminance(b);
  return (Math.max(x, y) + .05) / (Math.min(x, y) + .05);
}
describe("MZT semantic status palette", () => {
  it("isolates Mineral Royal from general information and preserves all other status tones", () => {
    expect(statusToneTokens).toEqual({ waiting: "--mz-status-waiting", working: "--mz-violet", success: "--mz-success", attention: "--mz-warning", danger: "--mz-danger", neutral: "--mz-muted" });
    expect(css).toContain("--mz-status-waiting: var(--mzt-status-waiting)");
    expect(literal("mzt-status-waiting")).toBe("#91C7C1");
    expect(literal("mzt-info")).toBe("#9DBFE8");
    for (const [name, color] of Object.entries({ "mzt-accent": "#BAA0E4", "mzt-success": "#57C889", "mzt-warning": "#D9AD68", "mzt-danger": "#E57B88", "mzt-text-muted": "#A59DB0" })) {
      expect(literal(name)).toBe(color);
    }
  });
  it.each(["mzt-bg","mzt-surface","mzt-surface-raised","mz-rail","mz-hover","mzt-selected","mz-focus-surface","mz-composer-focus-surface","mz-soft-rail","mz-danger-bg","mz-success-bg","mz-warning-bg","mz-info-bg"])("meets 4.5:1 text contrast on %s", surface => {
    expect(contrast(literal("mzt-status-waiting"), literal(surface))).toBeGreaterThanOrEqual(4.5);
  });
});
