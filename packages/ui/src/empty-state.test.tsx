import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EmptyState as LegacyEmptyState } from "./index";
import { EmptyState, type EmptyKind } from "./empty-state";
import { MonitorIcon } from "./atelier";

const kinds: EmptyKind[] = ["quiet", "search", "restricted", "observation"];
describe("MZT Empty System", () => {
  it("preserves the existing EmptyState contract unless explicitly opted in", () => {
    const html = renderToStaticMarkup(<EmptyState title="Нет записей" icon="clock"><p>Описание</p></EmptyState>);
    expect(html).toBe(renderToStaticMarkup(<LegacyEmptyState title="Нет записей" icon="clock"><p>Описание</p></LegacyEmptyState>));
    expect(html).toContain('class="mz-state-icon"');
    expect(html).toContain('data-mzt-geometry-size="card"');
    expect(html).not.toContain("data-empty-kind");
    expect(html).not.toContain("mz-empty-art");
    expect(html).toContain("Описание");
  });
  it.each(kinds)("renders %s as a decorative full-size illustration, not an error or loading state", kind => {
    const html = renderToStaticMarkup(<EmptyState title="Состояние" kind={kind}><p>Контекст</p></EmptyState>);
    expect(html).toContain(`data-empty-kind="${kind}"`);
    expect(html).toContain('data-empty-density="regular"');
    expect(html).toContain('data-mzt-geometry="rounded"');
    expect(html).toContain('data-mzt-geometry-size="card"');
    expect(html).toContain('class="mz-empty-art"');
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain("Контекст");
    expect(html).not.toContain('role="alert"');
    expect(html).not.toContain('role="status"');
    expect(html).not.toContain("<button");
  });
  it.each(kinds)("renders %s with shared compact geometry and existing icon", kind => {
    const html = renderToStaticMarkup(<EmptyState title="Состояние" kind={kind} density="compact" />);
    expect(html).toContain('data-mzt-geometry-size="dense"');
    expect(html).toContain('data-mzt-geometry="rounded"');
    expect(html).toContain('data-empty-density="compact"');
    expect(html).toContain('class="mz-state-icon" aria-hidden="true"');
    expect(html).not.toContain("mz-empty-art");
  });
  it("uses continuous inner shield and preserves the lock", () => {
    const html = renderToStaticMarkup(<EmptyState kind="restricted" title="Закрыто" />);
    expect(html).toContain("M36 12L52 19");
    expect(html).toContain("M30 29V24");
    expect(html).not.toContain("stroke-dasharray");
  });
  it("shows an empty monitor rather than fabricated observations", () => {
    const html = renderToStaticMarkup(<EmptyState kind="observation" title="Нет наблюдений" />);
    expect(html).toContain('width="60" height="43"');
    expect(html).toContain("M36 51V58M25 58H47");
    expect(html).not.toContain("<polyline");
    expect(html).not.toContain("stroke-dasharray");
    expect(html).not.toContain('role="status"');
  });
  it("preserves only a caller-provided action", () => {
    const html = renderToStaticMarkup(<EmptyState kind="search" title="Нет совпадений"><a href="/users">К списку</a></EmptyState>);
    expect(html.match(/<a /g)).toHaveLength(1);
    expect(html).toContain('href="/users"');
    expect(html).not.toContain("<button");
  });
});

it("uses the explicit compact device glyph without replacing the original regular illustration",()=>{
  const compact=renderToStaticMarkup(<EmptyState kind="quiet" density="compact" title="Нет устройств" icon={MonitorIcon}/>);
  expect(compact).toContain(renderToStaticMarkup(<MonitorIcon size={22}/>));
  expect(compact).not.toContain("mz-empty-art");
  const regular=renderToStaticMarkup(<EmptyState kind="quiet" title="Нет устройств" icon={MonitorIcon}/>);
  expect(regular).toContain("mz-empty-art");
  expect(regular).not.toContain(renderToStaticMarkup(<MonitorIcon size={22}/>));
});

it("allows a decorative illustration only for an opt-in regular state", () => {
  const art = <span data-test-art="signature">Decoration</span>;
  const regular = renderToStaticMarkup(<EmptyState kind="quiet" title="Состояние" illustration={art}><a href="/account/subscription">Моя подписка</a></EmptyState>);
  expect(regular).toContain('class="mz-empty-custom-art" aria-hidden="true"');
  expect(regular).toContain('data-test-art="signature"');
  expect(regular).not.toContain('class="mz-empty-art"');
  expect(regular).toContain('href="/account/subscription"');
  for (const compact of [
    <EmptyState kind="quiet" density="compact" title="Состояние" illustration={art} />,
    <EmptyState title="Состояние" illustration={art} />,
  ]) {
    const html = renderToStaticMarkup(compact);
    expect(html).not.toContain("data-test-art");
    expect(html).toContain('class="mz-state-icon"');
  }
});
