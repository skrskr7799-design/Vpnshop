import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { QuietLoad, LivingRefresh, StructuralSkeleton, type SkeletonLayout } from "./loading";

describe("MZT loading system", () => {
  it("announces a local read once and hides decorative motion", () => {
    const html = renderToStaticMarkup(<QuietLoad label="Проверяем данные…" />);
    expect(html.match(/role="status"/g)).toHaveLength(1);
    expect(html).toContain("Проверяем данные…");
    expect(html).toContain('aria-hidden="true"');
    expect(html).not.toContain("progressbar");
  });
  it("opts into bounded local dots without changing the legacy trace or status semantics", () => {
    const html = renderToStaticMarkup(<QuietLoad label="Проверяем срок…" motion="dots" />);
    expect(html.match(/role="status"/g)).toHaveLength(1);
    expect(html.match(/<circle\b/g)).toHaveLength(3);
    expect(html).toContain('data-local-active="true"');
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain("Проверяем срок…");
    expect(html).not.toMatch(/progressbar|aria-valuenow|mz-load-trace/);
    expect(renderToStaticMarkup(<QuietLoad />)).toContain("mz-load-trace");
  });
  it.each(["records","compact-records","catalog","detail","subscription","metrics"] as SkeletonLayout[])("renders %s without fake data or controls", layout => {
    const html = renderToStaticMarkup(<StructuralSkeleton layout={layout} label="Получаем сведения…" metricLabels={["Клиенты","Подписки"]} />);
    expect(html).toContain(`data-load-layout="${layout}"`);
    expect(html.match(/role="status"/g)).toHaveLength(1);
    expect(html).toContain("Получаем сведения…");
    expect(html).toContain('class="mz-load-content" aria-hidden="true"');
    expect(html).not.toMatch(/<button|<a |<input|progressbar|aria-valuenow|mz-chronograph/);
    expect(html).toContain('data-mzt-geometry="rounded"');
  });
  it("reserves the same refresh slot while announcing only actual work", () => {
    const idle = renderToStaticMarkup(<LivingRefresh active={false} />);
    const active = renderToStaticMarkup(<LivingRefresh active />);
    expect(idle).toContain('data-refresh-active="false"');
    expect(active).toContain('data-refresh-active="true"');
    expect(idle).toContain('class="mz-refresh-reserve" aria-hidden="true"');
    expect(active).toContain('class="mz-refresh-reserve" aria-hidden="true"');
    expect(idle).not.toContain("mz-refresh-current");
    expect(active).toContain("mz-refresh-current");
    expect(active.match(/role="status"/g)).toHaveLength(1);
    expect(idle).toContain('data-local-active="false"');
    expect(idle).not.toContain('data-local-active="true"');
    expect(active.match(/data-local-active="true"/g)).toHaveLength(1);
    expect(active.match(/data-local-active="false"/g)).toHaveLength(1);
  });
  it("renders only caller-authorized metric labels", () => {
    const html = renderToStaticMarkup(<StructuralSkeleton layout="metrics" metricLabels={["Клиенты","Подписки"]} />);
    expect(html).toContain("Клиенты");
    expect(html).toContain("Подписки");
    expect(html).not.toContain("Финансы");
  });
});
