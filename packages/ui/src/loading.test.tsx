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
  });
  it("renders only caller-authorized metric labels", () => {
    const html = renderToStaticMarkup(<StructuralSkeleton layout="metrics" metricLabels={["Клиенты","Подписки"]} />);
    expect(html).toContain("Клиенты");
    expect(html).toContain("Подписки");
    expect(html).not.toContain("Финансы");
  });
});
