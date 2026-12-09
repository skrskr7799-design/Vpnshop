import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Status, StatusView } from "./Status";
import { lookupStatus } from "./core";
import { StatusSymbol, statusSymbolPaths } from "./symbols";
import { supportStatus } from "./registry/support";
import { orderStatus } from "./registry/orders";
import { subscriptionPeriodContext } from "./registry/subscriptions";
import { sessionContext } from "./registry/security";
import { linkPolicy, deviceObservationStatus } from "./registry/access";
import { auditOutcome } from "./registry/audit";
import { integrationConfig, observationState } from "./registry/services";
import { audienceDelivery } from "./registry/notifications";
import { TimelineEntry } from "../events";
import type { StatusSymbol as SymbolName } from "./core";
import { ClockIcon, MessageSquareIcon, LoadingIcon, CircleCheckIcon, CirclePauseIcon, SearchIcon, CircleXIcon, LockIcon, HelpCircleIcon, WalletIcon, HourglassIcon, RefundIcon, FolderIcon, CirclePlusIcon, SendIcon, ArchiveIcon, RefreshIcon, AlertTriangleIcon, LayersIcon, CalendarIcon, LinkIcon, CircleMinusIcon, UserIcon, KeyIcon, MailIcon, MonitorIcon, ShieldIcon, PowerIcon, SettingsIcon, ShieldCheckIcon, ShieldXIcon, ShieldAlertIcon } from "../atelier";

describe("MZT semantic status", () => {
  it("uses approved role-specific labels and semantic SVG", () => {
    const customer = renderToStaticMarkup(<Status registry={supportStatus} value="WAITING_CUSTOMER" />);
    expect(customer).toContain("Нужен ответ");
    expect(customer).toContain('data-tone="attention"');
    expect(customer).toContain('width="16"');
    expect(customer).toContain('aria-hidden="true"');
    expect(customer).not.toContain("Поддержка ожидает вашего ответа.");
    const admin = renderToStaticMarkup(<Status registry={supportStatus} value="WAITING_CUSTOMER" audience="admin" mode="detailed" />);
    expect(admin).toContain("Ждёт клиента");
    expect(admin).toContain("Ожидается ответ клиента.");
    expect(admin).toContain('width="20"');
  });
  it("renders compact and neutral unknown without exposing raw code", () => {
    expect(renderToStaticMarkup(<Status registry={orderStatus} value="PAID" mode="compact" />)).toContain('width="14"');
    const unknown = renderToStaticMarkup(<StatusView presentation={lookupStatus(supportStatus, "PRIVATE_UNKNOWN")} />);
    expect(unknown).toContain("Неизвестно");
    expect(unknown).toContain('data-known="false"');
    expect(unknown).toContain('data-tone="neutral"');
    expect(unknown).not.toContain("PRIVATE_UNKNOWN");
  });
  it("retains 34 historical static geometries and renders 34 distinct runtime symbols", () => {
    expect(new Set(Object.values(statusSymbolPaths)).size).toBe(34);
    const actual = Object.keys(statusSymbolPaths).map(symbol => renderToStaticMarkup(<StatusSymbol symbol={symbol as SymbolName}/>));
    expect(new Set(actual).size).toBe(34);
    expect(renderToStaticMarkup(<StatusSymbol symbol="check" />)).toBe(renderToStaticMarkup(<CircleCheckIcon className="mz-semantic-status__symbol" size={16} weight="regular" aria-hidden="true" focusable="false"/>));
    expect(statusSymbolPaths.check).not.toBe(statusSymbolPaths.lock);
  });
});

describe("MZT record context is not connectivity", () => {
  it("preserves distinct customer and administrative wording for current session context", () => {
    expect(lookupStatus(sessionContext,"CURRENT","customer").label).toBe("Текущее устройство");
    const admin=lookupStatus(sessionContext,"CURRENT","admin");
    expect(admin.label).toBe("Текущий сеанс");
    expect(admin.tone).toBe("neutral");
    expect(admin.known).toBe(true);
  });
  it("uses neutral typed current markers for periods and authenticated sessions", () => {
    for(const [registry,label] of [[subscriptionPeriodContext,"Текущий период"],[sessionContext,"Текущее устройство"]] as const){
      const state=lookupStatus(registry,"CURRENT");
      expect(state.label).toBe(label);
      expect(state.tone).toBe("neutral");
      expect(state.known).toBe(true);
      expect(lookupStatus(registry,"ACTIVE").known).toBe(false);
    }
  });
});

const glyphCases = [
  ["clock", ClockIcon],
  ["message", MessageSquareIcon],
  ["progress", LoadingIcon],
  ["check", CircleCheckIcon],
  ["pause", CirclePauseIcon],
  ["search", SearchIcon],
  ["cancel", CircleXIcon],
  ["lock", LockIcon],
  ["unknown", HelpCircleIcon],
  ["wallet", WalletIcon],
  ["hourglass", HourglassIcon],
  ["refund", RefundIcon],
  ["folder", FolderIcon],
  ["plus", CirclePlusIcon],
  ["send", SendIcon],
  ["archive", ArchiveIcon],
  ["refresh", RefreshIcon],
  ["alert", AlertTriangleIcon],
  ["layers", LayersIcon],
  ["calendar", CalendarIcon],
  ["link", LinkIcon],
  ["minus", CircleMinusIcon],
  ["user", UserIcon],
  ["key", KeyIcon],
  ["mail", MailIcon],
  ["monitor", MonitorIcon],
  ["shield", ShieldIcon],
  ["power", PowerIcon],
  ["settings", SettingsIcon],
] as const;
describe("Atelier Q01–Q38 exact runtime glyphs",()=>{
  it.each(glyphCases)("uses approved %s at every supported size",(symbol,Glyph)=>{
    for(const size of [14,16,20] as const){
      const actual=renderToStaticMarkup(<StatusSymbol symbol={symbol} size={size}/>);
      expect(actual).toBe(renderToStaticMarkup(<Glyph className="mz-semantic-status__symbol" size={size} weight="regular" aria-hidden="true" focusable="false"/>));
      expect(actual).toContain('width="'+size+'"');
      expect(actual).toContain('height="'+size+'"');
      expect(actual).toContain('aria-hidden="true"');
    }
  });
  it.each(["unplug","priorityLow","priorityNormal","priorityHigh","priorityUrgent"] as const)("preserves original %s at every size",symbol=>{
    for(const size of [14,16,20] as const){
      const expected=renderToStaticMarkup(<svg className="mz-semantic-status__symbol" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d={statusSymbolPaths[symbol]}/></svg>);
      expect(renderToStaticMarkup(<StatusSymbol symbol={symbol} size={size}/>)).toBe(expected);
    }
  });
  it.each([
    [lookupStatus(linkPolicy,"ALLOW"), ShieldCheckIcon, "success", "Разрешено"],
    [lookupStatus(auditOutcome,"DENIED"), ShieldXIcon, "danger", "Отклонено"],
    [lookupStatus(integrationConfig,"CONTRACT_BLOCKED"), ShieldAlertIcon, "danger", "Не допущено"],
    [lookupStatus(audienceDelivery,"NO_CONSENT"), ShieldIcon, "neutral", "Нет согласия"],
  ] as const)("distinguishes contextual shield states without changing semantics",(presentation,Glyph,tone,label)=>{
    expect(presentation.symbol).toBe("shield");
    expect(presentation.tone).toBe(tone);
    expect(presentation.label).toBe(label);
    for(const [mode,size] of [["compact",14],["semantic",16],["detailed",20]] as const){
      const html=renderToStaticMarkup(<StatusView presentation={presentation} mode={mode}/>);
      expect(html).toContain(renderToStaticMarkup(<Glyph className="mz-semantic-status__symbol" size={size} weight="regular" aria-hidden="true" focusable="false"/>));
      expect(html).toContain('data-tone="'+tone+'"');
      expect(html).toContain(label);
    }
    const timeline=renderToStaticMarkup(<TimelineEntry presentation={presentation} timeLabel="12:00">Событие</TimelineEntry>);
    expect(timeline).toContain(renderToStaticMarkup(<Glyph className="mz-semantic-status__symbol" size={20} weight="regular" aria-hidden="true" focusable="false"/>));
  });
  it("does not confuse a registered device with a live VPN tunnel or an unavailable source with unlink",()=>{
    const registered=lookupStatus(deviceObservationStatus,"REGISTERED");
    expect(registered.description).toContain("не подтверждает активное подключение");
    expect(registered.symbol).toBe("check");
    const unavailable=lookupStatus(observationState,"UNAVAILABLE");
    expect(unavailable.symbol).toBe("unplug");
    expect(unavailable.tone).toBe("danger");
    expect(renderToStaticMarkup(<StatusView presentation={unavailable}/>)).toContain(statusSymbolPaths.unplug);
  });
});
