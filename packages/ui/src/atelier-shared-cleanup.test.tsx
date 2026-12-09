import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { PrecisionInput, ConfirmationBridge, FinancialImpact, ImpactPreview, QuietSignal } from "./index";
import { RecordFacts } from "./records";
import { ErrorSignal } from "./error-signal";
import { EmptyState } from "./empty-state";
import { Icon } from "./icons";
import { ClockIcon, MonitorIcon, CheckIcon, CircleCheckIcon, LoadingIcon, XIcon, RefreshIcon, LockIcon, AlertTriangleIcon, SearchIcon, InboxIcon, BanknoteIcon, ArrowRightIcon } from "./atelier";
describe("RF-04B shared contextual glyphs",()=>{
  it.each([ClockIcon,MonitorIcon])("retains native numeric constraints and described unit",(Glyph)=>{
    const html=renderToStaticMarkup(<PrecisionInput name="value" unit="шт." type="number" min={1} max={100} step={1} defaultValue={7} required aria-describedby="hint" leadingIcon={Glyph}/>);
    expect(html).toContain(renderToStaticMarkup(<Glyph size={18}/>));
    expect(html).toContain('type="number"');
    for(const attribute of ['min="1"','max="100"','step="1"','value="7"','required=""'])expect(html).toContain(attribute);
    const unit=html.match(/class="mz-precision-unit" id="([^"]+)"/)?.[1];
    expect(unit).toBeTruthy();
    expect(html).toContain('aria-describedby="hint '+unit+'"');
  });
  it("keeps explicit RecordFacts glyph and missing versus zero semantics",()=>{
    const html=renderToStaticMarkup(<RecordFacts items={[{key:"a",label:"Ноль",value:0,icon:MonitorIcon},{key:"b",label:"Нет данных",value:null,icon:"tv"}]}/>);
    expect(html).toContain(renderToStaticMarkup(<MonitorIcon size={16}/>));
    expect(html).toContain(renderToStaticMarkup(<Icon name="tv" size={16}/>));
    expect(html).toContain("<dd>0</dd>");
    expect(html).toContain("<dd>—</dd>");
  });
  it("retains original unlink in inline confirmation and accepts explicit named glyph",()=>{
    const common={open:true,title:"Подтверждение",confirmLabel:"Подтвердить",onClose:()=>{},onConfirm:()=>{}};
    expect(renderToStaticMarkup(<ConfirmationBridge {...common} icon="unlink">Последствия</ConfirmationBridge>)).toContain(renderToStaticMarkup(<Icon name="unlink" size={20}/>));
    expect(renderToStaticMarkup(<ConfirmationBridge {...common} icon={LockIcon}>Последствия</ConfirmationBridge>)).toContain(renderToStaticMarkup(<LockIcon size={20}/>));
  });
  it("keeps financial absence distinct from zero",()=>{
    const html=renderToStaticMarkup(<FinancialImpact label="Возврат" amount={null}>Данные</FinancialImpact>);
    expect(html).toContain(renderToStaticMarkup(<BanknoteIcon size={22}/>));
    expect(html).toContain("Сумма не подтверждена");
  });
  it.each(["delta","flow"] as const)("uses contextual arrow in %s comparison",appearance=>{
    const html=renderToStaticMarkup(<ImpactPreview appearance={appearance} rows={[{key:"x",label:"Лимит",prior:"1",next:"2",state:"changed"}]}/>);
    expect(html).toContain(renderToStaticMarkup(<ArrowRightIcon size={appearance==="delta"?18:20}/>));
  });
  it.each([["success",CheckIcon],["waiting",ClockIcon],["working",LoadingIcon]] as const)("preserves generic signal meaning %s",(tone,Glyph)=>{
    const html=renderToStaticMarkup(<QuietSignal tone={tone}>Сообщение</QuietSignal>);
    expect(html).toContain(renderToStaticMarkup(<Glyph size={16}/>));
    expect(html).not.toContain(renderToStaticMarkup(<CircleCheckIcon size={16}/>));
    expect(html).toContain('data-tone="'+tone+'"');
  });
  it.each([["waiting","availability",ClockIcon],["danger","restriction",LockIcon],["attention","restriction",AlertTriangleIcon],["neutral","cancelled",XIcon],["danger","conflict",RefreshIcon]] as const)("preserves branch ordering for %s/%s",(tone,kind,Glyph)=>{
    const html=renderToStaticMarkup(<ErrorSignal presentation={{title:"Состояние",description:"Контекст",tone,kind}}/>);
    expect(html).toContain(renderToStaticMarkup(<Glyph size={16}/>));
    expect(html).toContain('role="alert"');
  });
  it.each([["quiet",InboxIcon],["search",SearchIcon],["restricted",LockIcon],["observation",MonitorIcon]] as const)("uses compact %s without altering regular art",(kind,Glyph)=>{
    const compact=renderToStaticMarkup(<EmptyState kind={kind} density="compact" title="Нет данных"/>);
    expect(compact).toContain(renderToStaticMarkup(<Glyph size={22}/>));
    expect(compact).not.toContain("mz-empty-art");
    expect(renderToStaticMarkup(<EmptyState kind={kind} title="Нет данных"/>)).toContain("mz-empty-art");
  });
});
