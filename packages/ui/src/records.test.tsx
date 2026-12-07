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
    const html = renderToStaticMarkup(<DeviceRecord name="Synthetic device" icon="phone" platform="Android" registered="07.12.2026" updated="08.12.2026" status="REGISTERED" action={<IconButton icon="unlink" label="Отвязать Synthetic device" aria-disabled={true} />} />);
    expect(html).toContain('aria-label="Отвязать Synthetic device"');
    expect(html).toContain('aria-disabled="true"');
    expect(html).toContain("Обновлено 08.12.2026");
    expect(html).toContain("Зарегистрировано");
    expect(html).toContain('data-tone="success"');
    const stale=renderToStaticMarkup(<DeviceRecord name="Unknown" icon="monitor" registered="—" status="STALE"/>);
    expect(stale).toContain('data-tone="attention"');
    expect(stale).toContain("Последние известные данные");
    expect(stale).not.toContain("Зарегистрировано");
  });
  it("uses an existing signature host without adding nested geometry or inventing a name", () => {
    const html=renderToStaticMarkup(<Identity name={null} label="Имя" missingName="Не выбрано" appearance="signature" embedded action={<span>Lock</span>}/>);
    expect(html).toContain('data-embedded="true"');
    expect(html).not.toContain("cipher-duo");
    expect(html).toContain("Не выбрано");
    expect(html).toContain("Lock");
  });
  it("reuses full reference in labelled facts without duplicate label", () => {
    const id="aBcD0123-4567-89ab-cdef";
    const html=renderToStaticMarkup(<RecordReference value={id} copy showLabel={false}/>);
    expect(html).not.toContain("mz-record-reference-label");
    expect(html).toContain('>'+id+'</code>');
    expect(html).toContain('aria-label="Копировать идентификатор"');
  });
});
