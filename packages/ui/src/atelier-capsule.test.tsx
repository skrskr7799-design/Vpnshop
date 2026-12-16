import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { SectionCapsule } from "./index";
import { DashboardIcon, SubscriptionIcon, MonitorIcon, ShieldIcon, WalletIcon, MessageCircleIcon, HistoryIcon, MoreHorizontalIcon } from "./atelier";

const items = [
  {value:"overview",label:"Обзор",icon:DashboardIcon},
  {value:"subscription",label:"Подписка",icon:SubscriptionIcon},
  {value:"devices",label:"Устройства",icon:MonitorIcon},
  {value:"security",label:"Безопасность",icon:ShieldIcon},
  {value:"finance",label:"Финансы",icon:WalletIcon,overflow:true},
  {value:"contact",label:"Связь",icon:MessageCircleIcon,overflow:true},
  {value:"journal",label:"Журнал",icon:HistoryIcon,overflow:true},
];
describe("Atelier section capsule",()=>{
  for(const item of items){
    it("renders the approved named glyph for "+item.value,()=>{
      const html=renderToStaticMarkup(<SectionCapsule label="Разделы" items={items} value={item.value} onChange={()=>{}} panelId="panel"/>);
      const Glyph=item.icon;
      expect(html).toContain(renderToStaticMarkup(<Glyph size={21}/>));
      expect(html).toContain('aria-controls="panel"');
      expect(html).toContain(item.overflow?'data-current="true"':'aria-pressed="true"');
    });
  }
  it("renders MoreHorizontal only when no overflow item is selected",()=>{
    const common={label:"Разделы",items,onChange:()=>{},panelId:"panel"};
    const primary=renderToStaticMarkup(<SectionCapsule {...common} value="overview"/>);
    const selected=renderToStaticMarkup(<SectionCapsule {...common} value="journal"/>);
    expect(primary).toContain(renderToStaticMarkup(<MoreHorizontalIcon size={21}/>));
    expect(selected).not.toContain(renderToStaticMarkup(<MoreHorizontalIcon size={21}/>));
    expect(selected).toContain(renderToStaticMarkup(<HistoryIcon size={21}/>));
    expect(selected).toContain('data-current="true"');
  });
  it("uses the full available rail width and keeps overflow a separate native dialog action",()=>{
    const html=renderToStaticMarkup(<SectionCapsule label="Разделы" items={items} value="devices" onChange={()=>{}} panelId="panel"/>);
    expect(html).toContain("grid-template-columns:repeat(5, minmax(44px, 1fr))");
    expect(html).not.toContain("max-width:");
    expect(html).toContain("inset-inline-start:calc(4px + (100% - 8px) * 2 / 5)");
    expect(html).not.toContain("data-dragging");
    expect(html).not.toContain("data-preview");
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(html).toContain('aria-haspopup="dialog"');
  });
  it("retains the legacy glyph path for unmigrated consumers",()=>{
    const html=renderToStaticMarkup(<SectionCapsule label="Разделы" items={[{value:"legacy",label:"Раздел",icon:"grid"}]} value="legacy" onChange={()=>{}} panelId="panel"/>);
    expect(html).toContain('aria-label="Раздел"');
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('width="21"');
  });
});
