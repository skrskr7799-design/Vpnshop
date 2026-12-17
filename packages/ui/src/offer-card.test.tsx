import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { OfferCard } from "./offer-card";
const fields={name:"MZT",price:"123,45 ₽",terms:"1 мес. · до 5 устройств"};
describe("CX-01C shared OfferCard", () => {
  it("preserves storefront structure and geometry", () => {
    const html=renderToStaticMarkup(<OfferCard {...fields} mode="catalog" salesClosed={false} disabled={false} onChoose={()=>{}}/>);
    expect(html).toContain('class="mz-card mzt-panel mzt-offer"');
    expect(html).toContain('<header><h2>MZT</h2></header><p class="mzt-price">123,45 ₽</p><p class="mz-muted">1 мес. · до 5 устройств</p>');
    expect(html).toContain('type="button"');
    expect(html).not.toContain('disabled=""');
  });
  it("retains unavailable sales without rendering a purchase button", () => {
    const html=renderToStaticMarkup(<OfferCard {...fields} mode="catalog" salesClosed disabled={false} onChoose={()=>{}}/>);
    expect(html).toContain("Покупка временно недоступна");
    expect(html).not.toContain("<button");
  });
  it("renders a disabled non-submit control in preview and blocked catalog", () => {
    const preview=renderToStaticMarkup(<OfferCard {...fields} mode="preview"/>);
    const blocked=renderToStaticMarkup(<OfferCard {...fields} mode="catalog" salesClosed={false} disabled onChoose={()=>{}}/>);
    for (const html of [preview,blocked]) {
      expect(html).toContain('disabled=""');
      expect(html).toContain('type="button"');
      expect(html).toContain("Выбрать");
    }
    expect(preview.replace('data-offer-card="preview"','data-offer-card="catalog"')).toBe(blocked);
  });
});
