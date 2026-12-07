import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Status, StatusView } from "./Status";
import { lookupStatus } from "./core";
import { StatusSymbol, statusSymbolPaths } from "./symbols";
import { supportStatus } from "./registry/support";
import { orderStatus } from "./registry/orders";
import { subscriptionPeriodContext } from "./registry/subscriptions";
import { sessionContext } from "./registry/security";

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
  it("renders 34 distinct static SVG geometries", () => {
    expect(new Set(Object.values(statusSymbolPaths)).size).toBe(34);
    expect(renderToStaticMarkup(<StatusSymbol symbol="check" />)).toContain(statusSymbolPaths.check);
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
