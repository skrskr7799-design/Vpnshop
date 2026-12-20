import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { StatusView } from "./Status";
import { StatusSymbol } from "./symbols";
import { lookupStatus } from "./core";
import { describe, expect, it } from "vitest";
import { statusSymbolPaths } from "./symbols";
import { supportStatus, supportPriority } from "./registry/support";
import { orderStatus, orderState } from "./registry/orders";
import { paymentStatus, paymentAttemptStatus, refundApprovalStatus } from "./registry/payments";
import { financeCaseStatus, moneyStatus } from "./registry/finance";
import { subscriptionRight, subscriptionWarning, subscriptionPeriodContext } from "./registry/subscriptions";
import { deliveryStatus, panelAccessStatus, connectionState, linkPolicy, deviceObservationStatus } from "./registry/access";
import { userStatus, staffStatus } from "./registry/accounts";
import { registrationState, accountActivation } from "./registry/activation";
import { sessionState, emailState, credentialState, staffEnrollment, identityUsability, sessionContext } from "./registry/security";
import { offerPublication, offerSale } from "./registry/offers";
import { fulfillmentJob } from "./registry/jobs";
import { observationState, integrationConfig, featureAvailability, metricAttention } from "./registry/services";
import { panelInventory, panelAdoption } from "./registry/inventory";
import { audienceDelivery, noticeReadState } from "./registry/notifications";
import { audienceResult } from "./registry/audiences";
import { auditOutcome } from "./registry/audit";
const registries = { staffEnrollment, identityUsability, metricAttention, panelAdoption, supportStatus, supportPriority, orderStatus, orderState, paymentStatus, paymentAttemptStatus, refundApprovalStatus, financeCaseStatus, moneyStatus, subscriptionRight, subscriptionWarning, deliveryStatus, panelAccessStatus, connectionState, linkPolicy, userStatus, staffStatus, registrationState, accountActivation, sessionState, emailState, credentialState, offerPublication, offerSale, fulfillmentJob, observationState, integrationConfig, featureAvailability, panelInventory, audienceDelivery, noticeReadState, audienceResult, auditOutcome };
// The original lab is a frozen historical artifact. Only explicitly reviewed
// post-baseline additions are excluded from its parity check, never from runtime coverage.
const postBaselineEntries = new Set(["refundApprovalStatus:EXPIRED", "panelAdoption:REJECTED"]);
const historicalRegistries = Object.fromEntries(Object.entries(registries).map(([name, registry]) => [
  name, Object.fromEntries(Object.entries(registry).filter(([code]) => !postBaselineEntries.has(name + ":" + code))),
]));
const lab = readFileSync(new URL("../../../../docs/design/MZT_Status_Lab.html", import.meta.url), "utf8");
describe("MZT Status Lab", () => {
  it("contains every historical registry entry and identical original SVG geometry", () => {
    const rows = [...lab.matchAll(/<div class="registry-row" data-registry="([^"]+)" data-code="([^"]+)" data-symbol="([^"]+)">([\s\S]*?)(?=<div class="registry-row"|<\/details>)/g)];
    expect(rows).toHaveLength(159);
    expect(rows).toHaveLength(Object.values(historicalRegistries).reduce((n, registry) => n + Object.keys(registry).length, 0));
    expect(new Set(rows.map(row => row[1] + ":" + row[2])).size).toBe(rows.length);
    for (const [name, registry] of Object.entries(historicalRegistries)) for (const [code, entry] of Object.entries(registry)) {
      const row = rows.find(item => item[1] === name && item[2] === code);
      expect(row?.[3]).toBe(entry.symbol);
      expect(row?.[4]).toContain(entry.customer.label);
      expect(row?.[4]).toContain('data-tone="' + entry.tone + '"');
      if (entry.admin) expect(row?.[4]).toContain(entry.admin.label);
      expect(statusSymbolPaths[entry.symbol]).toBeTruthy();
    }
    for (const [symbol, path] of Object.entries(statusSymbolPaths)) expect(lab).toContain('<g id="s-' + symbol + '"><path d="' + path + '"/>');
  });
  it("requires no scripts, external resources or event handlers", () => {
    expect(lab).not.toMatch(/<script\b|\son\w+=|https?:\/\//i);
    expect(lab).toContain('<details class="domain"');
  });
});

it("uses the approved Mineral Royal waiting token in the standalone lab", () => {
  expect(lab).toContain("--mz-status-waiting:#91C7C1");
  expect(lab).toContain('.mz-semantic-status[data-tone="waiting"]{color:var(--mz-status-waiting)}');
});

// Original lab remains immutable; generate the comparison from installed SDK SSR.
it("renders a self-contained Atelier comparison lab from the current runtime", () => {
  const current = { ...registries, subscriptionPeriodContext, deviceObservationStatus, sessionContext };
  const sizes = [14,16,20];
  const variants = [...Object.keys(statusSymbolPaths).map(symbol=>({symbol})), ...["check","x","alert"].map(shieldVariant=>({symbol:"shield",shieldVariant}))];
  const icon = (symbol,size,shieldVariant) => h(StatusSymbol,{symbol,size,shieldVariant});
  const original = (symbol,size) => h("svg",{className:"mz-semantic-status__symbol",width:size,height:size,viewBox:"0 0 24 24",fill:"none",stroke:"currentColor",strokeWidth:1.8,strokeLinecap:"round",strokeLinejoin:"round","aria-hidden":"true",focusable:"false"},h("path",{d:statusSymbolPaths[symbol]}));
  const comparison = variants.map(({symbol,shieldVariant}) => {
    const row = (label,render) => h("div",{className:"specimens"},h("small",null,label),sizes.map(size=>h("span",{key:size},render(size))));
    return h("article",{className:"panel variant",key:symbol+":"+shieldVariant},
      h("code",null,symbol+(shieldVariant?":"+shieldVariant:"")),
      row("Оригинал",size=>original(symbol,size)),row("Atelier",size=>icon(symbol,size,shieldVariant)));
  });
  const domains = Object.entries(current).map(([name,registry]) => {
    const rows = Object.keys(registry).map(code => {
      const copies = ["customer","admin"].map(audience => h("div",{className:"role",key:audience},h("small",null,audience),h(StatusView,{presentation:lookupStatus(registry,code,audience),mode:"detailed"})));
      return h("div",{className:"registry-row",key:code,"data-registry":name,"data-code":code},h("code",{className:"code"},code),h("div",{className:"copy"},copies));
    });
    return h("details",{className:"domain",key:name},h("summary",null,name),h("div",{className:"group"},rows));
  });
  const body=renderToStaticMarkup(h("main",null,
    h("header",{className:"hero"},h("p",{className:"eyebrow"},"MZT / Atelier SDK 1.0.0 / RF-04"),h("h1",null,"Atelier Status Lab"),h("p",null,"Оригинал и текущий рендер. Размеры 14, 16, 20 px; цвета исторического MZT Status Lab.")),
    h("section",null,h("h2",null,"Геометрия: оригинал → Atelier"),h("div",{className:"grid"},comparison)),
    h("section",null,h("h2",null,"Актуальные реестры"),domains)));
  const css=lab.match(/<style>([\s\S]*?)<\/style>/)?.[1];
  expect(css).toBeTruthy();
  const html='<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>MZT Atelier Status Lab</title><style>'+css+'</style></head><body>'+body+'</body></html>';
  expect((body.match(/data-registry="/g)??[]).length).toBe(Object.values(current).reduce((n,registry)=>n+Object.keys(registry).length,0));
  expect(html).not.toMatch(/<script\b|\son\w+=|(?:src|href)="https?:\/\//i);
  expect(html).toContain('data-code="CURRENT"');
  expect(html).toContain('data-code="REGISTERED"');
  for (const key of postBaselineEntries) {
    const [name, code] = key.split(":");
    expect(registries[name]?.[code]).toBeTruthy();
    expect(html).toContain('data-registry="' + name + '" data-code="' + code + '"');
  }
  expect(refundApprovalStatus.EXPIRED).toMatchObject({ tone:"neutral", symbol:"hourglass", customer:{label:"Истекло"} });
  expect(lab).not.toContain('data-registry="refundApprovalStatus" data-code="EXPIRED"');
  expect(panelAdoption.REJECTED).toMatchObject({tone:"neutral",symbol:"cancel",customer:{label:"Отклонён"}});
  expect(lab).not.toContain('data-registry="panelAdoption" data-code="REJECTED"');
  for (const variant of ["check","x","alert"]) expect(html).toContain(renderToStaticMarkup(icon("shield",20,variant)));
  const output=process.env.MZT_ATELIER_STATUS_LAB;
  if(output){mkdirSync(dirname(output),{recursive:true});writeFileSync(output,html,"utf8");}
});
