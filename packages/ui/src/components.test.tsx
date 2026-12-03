import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BrandMark, Button, Disclosure, PageHeader, MobileNavigation, FormField, Input, LabyrinthBackground, BrandOpening, SubscriptionChronograph, StatusIndicator, statusTone } from "./index";

describe("MZT UI semantics", () => {
  it("keeps a status label together in one wrapping flex child", () => {
    const html = renderToStaticMarkup(<StatusIndicator status="WAITING_EXTERNAL">Ожидает подтверждения</StatusIndicator>);
    expect(html).toContain('<span class="mz-status-label">Ожидает подтверждения</span>');
    expect(html).toContain('aria-hidden="true"');
  });
  it("keeps page headings separate from actions for responsive layout", () => {
    const html = renderToStaticMarkup(<PageHeader title="Поддержка" actions={<Button>Новое обращение</Button>} />);
    expect(html).toContain('class="mz-page-heading"');
    expect(html).toContain('class="mz-actions"');
    expect(html).toContain("Поддержка");
    expect(html).toContain("Новое обращение");
  });
  it("retains native mobile navigation and expanded menu semantics", () => {
    const html = renderToStaticMarkup(<MobileNavigation label="Разделы" expanded={false} onMore={() => {}}><a href="/account">Обзор</a></MobileNavigation>);
    expect(html).toContain('aria-label="Разделы"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('href="/account"');
  });
  it("preserves native disclosure semantics, content and danger presentation", () => {
    const html = renderToStaticMarkup(<Disclosure label="Остановить сверку" variant="action" icon="stop" danger open><p>Причина</p></Disclosure>);
    expect(html).toMatch(/<details[^>]*open=""/);
    expect(html).toContain('data-danger="true"');
    expect(html).toContain("Остановить сверку");
    expect(html).toContain("Причина");
    expect(html).toContain("mz-disclosure-chevron");
  });
  it("keeps compact disclosure menus accessible without a duplicate chevron", () => {
    const html = renderToStaticMarkup(<Disclosure variant="menu" icon="more" label="Действия с устройством">Действия</Disclosure>);
    expect(html).toContain('aria-label="Действия с устройством"');
    expect(html).not.toContain("mz-disclosure-chevron");
  });
  it("renders a pending native button with its original accessible name", () => {
    const html = renderToStaticMarkup(<Button loading>Создать заказ</Button>);
    expect(html).toContain('disabled=""');
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain("Создать заказ");
  });

  it("associates the control with a label and its announced validation error", () => {
    const html = renderToStaticMarkup(<FormField label="Почта" error="Проверьте адрес">
      {props => <Input {...props} type="email" />}
    </FormField>);
    const [, id] = html.match(/<label for="([^"]+)"/) ?? [];
    expect(id).toBeTruthy();
    expect(html).toContain(`aria-describedby="${id}-note"`);
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain('role="alert"');
  });

  it.each([["READY", "success"], ["STALE", "warning"], ["HELD", "danger"], ["WAITING_EXTERNAL", "info"],
    ["NOT_REQUESTED", "neutral"]])("keeps %s distinct", (status, tone) => {
    expect(statusTone(status)).toBe(tone);
    expect(renderToStaticMarkup(<StatusIndicator status={status}>Состояние</StatusIndicator>)).toContain("Состояние");
  });

  it("keeps the eight background rings and uses the original logo assembly for entry", () => {
    const still = renderToStaticMarkup(<LabyrinthBackground scene="admin" />);
    const opening = renderToStaticMarkup(<BrandOpening />);
    expect(still.match(/class="mz-orbit-ring"/g)).toHaveLength(8);
    expect(still).toContain('aria-hidden="true"');
    expect(still).toContain("maze-v5-glints.svg");
    expect(still).not.toContain("animateMotion");
    expect(opening).toContain("mzt-assembly.svg");
    expect(opening).toContain('role="status"');
    expect(opening).not.toContain("mz-orbit-ring");
  });

  it("shows days without assuming a percentage when the confirmed interval is unknown", () => {
    const countOnly = renderToStaticMarkup(<SubscriptionChronograph days={12} warning={false} />);
    expect(countOnly).toContain("<strong>12</strong>");
    expect(countOnly).not.toContain("stroke-dasharray");
    const withPeriod = renderToStaticMarkup(<SubscriptionChronograph days={2} fraction={0.25} warning />);
    expect(withPeriod).toContain('data-warning="true"');
    expect(withPeriod).toContain('stroke-dasharray="0.25 1"');
    expect(withPeriod.match(/class="mz-orbit-ring"/g)).toHaveLength(8);
  });

  it("exposes an accessible brand image and reserves its square proportions", () => {
    const html = renderToStaticMarkup(<BrandMark />);
    expect(html).toMatch(/<img[^>]+src="[^"]*mzt-master.svg[^"]*"[^>]+width="940" height="940" alt="MZT"/);
    expect(renderToStaticMarkup(<BrandMark variant="wordmark" />)).toContain('width="747" height="250"');
  });
});
