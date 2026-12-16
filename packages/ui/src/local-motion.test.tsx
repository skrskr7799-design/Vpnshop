import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LocalQuietLoad, LocalLivingRefresh } from "./local-motion";
import { QuietLoad } from "./loading";

describe("FE-03B local waiting", () => {
  it("renders three decorative dots and one real status, preserving the original trace", () => {
    const html = renderToStaticMarkup(<LocalQuietLoad label="Проверяем срок…" />);
    expect(html.match(/role="status"/g)).toHaveLength(1);
    expect(html.match(/<circle\b/g)).toHaveLength(3);
    expect(html).toContain('data-local-active="true"');
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain("Проверяем срок…");
    expect(html).not.toMatch(/progressbar|aria-valuenow|mz-load-trace/);
    expect(renderToStaticMarkup(<QuietLoad />)).toContain("mz-load-trace");
  });
  it("only animates the visible refresh, never the reserved slot", () => {
    const idle = renderToStaticMarkup(<LocalLivingRefresh active={false} />);
    const active = renderToStaticMarkup(<LocalLivingRefresh active />);
    expect(idle).toContain('data-local-active="false"');
    expect(idle).not.toContain('data-local-active="true"');
    expect(idle).not.toContain("mz-refresh-current");
    expect(active.match(/data-local-active="true"/g)).toHaveLength(1);
    expect(active.match(/data-local-active="false"/g)).toHaveLength(1);
    expect(active.match(/role="status"/g)).toHaveLength(1);
  });
});
