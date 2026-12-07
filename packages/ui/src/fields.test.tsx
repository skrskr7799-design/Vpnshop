import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FormField, Input, PrecisionInput } from "./index";

describe("MZT Field Foundation", () => {
  it("keeps ordinary fields free of fabricated validation and status", () => {
    const html = renderToStaticMarkup(<FormField label="Имя" hint="Имя аккаунта">{field => <Input {...field} name="name" required />}</FormField>);
    expect(html).toContain('name="name"');
    expect(html).toContain('required=""');
    expect(html).not.toContain("aria-invalid");
    expect(html).not.toContain('role="status"');
    expect(html).not.toContain('role="alert"');
  });
  it.each(["checking", "confirmed", "unavailable"] as const)("announces explicit %s without claiming invalidity", state => {
    const html = renderToStaticMarkup(<FormField label="Имя" feedback={{ state, message: "Сведения" }} reserveNote>{field => <Input {...field} />}</FormField>);
    const [, id] = html.match(/<label for="([^"]+)"/) ?? [];
    expect(id).toBeTruthy();
    expect(html).toContain(`data-field-feedback="${state}"`);
    expect(html).toContain('data-field-reserve-note="true"');
    expect(html).toContain(`aria-describedby="${id}-note"`);
    expect(html).toContain('role="status"');
    expect(html).not.toContain("aria-invalid");
    expect(html).not.toContain('role="alert"');
  });
  it("gives explicit error precedence and preserves FormFeedback linkage", () => {
    const html = renderToStaticMarkup(<FormField label="Имя" error="Занято" feedback={{ state: "confirmed", message: "Доступно" }} reserveNote>{field => <Input {...field} />}</FormField>);
    const [, id] = html.match(/<label for="([^"]+)"/) ?? [];
    expect(id).toBeTruthy();
    expect(html).toContain(`aria-describedby="${id}-note"`);
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain('role="alert"');
    expect(html).not.toContain('role="status"');
    expect(html).not.toContain("Доступно");
    expect(html).not.toContain("data-field-feedback");
  });
  it("reserves a note without describing an empty node", () => {
    const html = renderToStaticMarkup(<FormField label="Имя" reserveNote>{field => <Input {...field} />}</FormField>);
    expect(html).toContain('data-field-reserve-note="true"');
    expect(html).toContain('role="status"');
    expect(html).not.toContain("aria-describedby");
  });
  it("keeps precision values native and associates both unit and error", () => {
    const html = renderToStaticMarkup(<FormField label="Стоимость" error="Проверьте сумму">{field =>
      <PrecisionInput {...field} unit="₽" leadingIcon="money" name="amount" type="number" defaultValue="490" min={0} step="0.01" required />
    }</FormField>);
    const [, id] = html.match(/<label for="([^"]+)"/) ?? [];
    const [, unitId] = html.match(/class="mz-precision-unit" id="([^"]+)"/) ?? [];
    expect(id).toBeTruthy();
    expect(unitId).toBeTruthy();
    expect(html).toContain(`aria-describedby="${id}-note ${unitId}"`);
    for (const attr of ['type="number"', 'name="amount"', 'value="490"', 'min="0"', 'step="0.01"', 'required=""', 'aria-invalid="true"']) expect(html).toContain(attr);
    expect(html.match(/<input\b/g)).toHaveLength(1);
    expect(html).toContain("₽");
  });
  it("does not change readonly/disabled semantics or insert synthetic controls", () => {
    const read = renderToStaticMarkup(<PrecisionInput unit="ГБ" name="traffic" readOnly defaultValue="500" />);
    expect(read).toMatch(/readonly=""/i);
    expect(read).not.toContain('disabled=""');
    const disabled = renderToStaticMarkup(<PrecisionInput unit="ГБ" disabled />);
    expect(disabled).toContain('disabled=""');
    expect(disabled).not.toContain("<button");
  });
});
