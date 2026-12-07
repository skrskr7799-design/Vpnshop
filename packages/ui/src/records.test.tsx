import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Identity, DeviceRecord, RecordReference, identityInitial, shortReference } from "./records";
import { IconButton } from "./index";

describe("MZT record presentation", () => {
  it("uses a single letter with an honest missing-name fallback", () => {
    expect(identityInitial("  Роман")).toBe("Р");
    expect(identityInitial("Skream")).toBe("S");
    expect(identityInitial(null)).toBe("—");
    expect(identityInitial("   ")).toBe("—");
    expect(identityInitial("ß")).toBe("S");
  });
  it("reserves cipher-duo for signature identity; compact stays undecorated", () => {
    const full = renderToStaticMarkup(<Identity name="Skream" appearance="signature" contact="contact" role="Клиент" status="Активен" />);
    expect(full).toContain('data-mzt-geometry="cipher-duo"');
    expect(full).toContain('class="mz-record-avatar" aria-hidden="true">S');
    expect(full).toContain("Активен");
    expect(renderToStaticMarkup(<Identity name={null} />)).toContain("Имя не указано");
    expect(renderToStaticMarkup(<Identity name="Skream" />)).not.toContain("cipher-duo");
  });
  it("preserves the literal reference and explicitly reveals the whole value", () => {
    const id = "aBcD0123-4567-89ab-cdef";
    expect(shortReference(id)).toBe("aBcD0123");
    const html = renderToStaticMarkup(<RecordReference value={id} compact copy />);
    expect(html).toContain('title="' + id + '"');
    expect(html).toContain("Полный ID");
    expect(html).toContain("Копировать полный идентификатор");
    expect(renderToStaticMarkup(<RecordReference value={null} copy />)).not.toContain("<button");
  });
  it("does not invent device state or actions and keeps approved geometry", () => {
    const plain = renderToStaticMarkup(<DeviceRecord name="Unknown" icon="monitor" registered="—" />);
    expect(plain).toContain('data-mzt-geometry="cipher-duo"');
    expect(plain).not.toContain("Зарегистрировано");
    expect(plain).not.toContain("<button");
    const html = renderToStaticMarkup(<DeviceRecord name="Synthetic device" icon="phone" platform="Android" registered="07.12.2026" updated="08.12.2026" status="Зарегистрировано" action={<IconButton icon="unlink" label="Отвязать Synthetic device" aria-disabled={true} />} />);
    expect(html).toContain('aria-label="Отвязать Synthetic device"');
    expect(html).toContain('aria-disabled="true"');
    expect(html).toContain("Обновлено 08.12.2026");
    expect(html).toContain("Зарегистрировано");
  });
});
