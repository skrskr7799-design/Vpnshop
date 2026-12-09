import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { MetricCard, Disclosure } from "./index";
import { RecordCard } from "./records";
import { SubscriptionIcon, ReceiptIcon, BanknoteIcon, CalendarIcon } from "./atelier";
describe("Atelier commerce slots",()=>{
  it.each([SubscriptionIcon,ReceiptIcon,BanknoteIcon])("retains metric data and decorative glyph",(Glyph)=>{
    const html=renderToStaticMarkup(<MetricCard label="Показатель" value="123" icon={Glyph}/>);
    expect(html).toContain(renderToStaticMarkup(<Glyph size={20}/>));
    expect(html).toContain("123");
  });
  it.each([ReceiptIcon,CalendarIcon])("retains record and native details",(Glyph)=>{
    const html=renderToStaticMarkup(<RecordCard density="balanced" reference="№ fixture" title="Запись" icon={Glyph} details={<Disclosure label="Сведения" icon={Glyph}>Данные</Disclosure>}/>);
    expect(html).toContain(renderToStaticMarkup(<Glyph size={22}/>));
    expect(html).toContain(renderToStaticMarkup(<Glyph size={18}/>));
    expect(html).toContain("<details");
    expect(html).toContain("№ fixture");
  });
});
