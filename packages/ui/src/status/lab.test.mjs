import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { statusSymbolPaths } from "./symbols";
import { supportStatus, supportPriority } from "./registry/support";
import { orderStatus, orderState } from "./registry/orders";
import { paymentStatus, paymentAttemptStatus, refundApprovalStatus } from "./registry/payments";
import { financeCaseStatus, moneyStatus } from "./registry/finance";
import { subscriptionRight, subscriptionWarning } from "./registry/subscriptions";
import { deliveryStatus, panelAccessStatus, connectionState, linkPolicy } from "./registry/access";
import { userStatus, staffStatus } from "./registry/accounts";
import { registrationState, accountActivation } from "./registry/activation";
import { sessionState, emailState, credentialState, staffEnrollment, identityUsability } from "./registry/security";
import { offerPublication, offerSale } from "./registry/offers";
import { fulfillmentJob } from "./registry/jobs";
import { observationState, integrationConfig, featureAvailability, metricAttention } from "./registry/services";
import { panelInventory, panelAdoption } from "./registry/inventory";
import { audienceDelivery, noticeReadState } from "./registry/notifications";
import { audienceResult } from "./registry/audiences";
import { auditOutcome } from "./registry/audit";
const registries = { staffEnrollment, identityUsability, metricAttention, panelAdoption, supportStatus, supportPriority, orderStatus, orderState, paymentStatus, paymentAttemptStatus, refundApprovalStatus, financeCaseStatus, moneyStatus, subscriptionRight, subscriptionWarning, deliveryStatus, panelAccessStatus, connectionState, linkPolicy, userStatus, staffStatus, registrationState, accountActivation, sessionState, emailState, credentialState, offerPublication, offerSale, fulfillmentJob, observationState, integrationConfig, featureAvailability, panelInventory, audienceDelivery, noticeReadState, audienceResult, auditOutcome };
const lab = readFileSync(new URL("../../../../docs/design/MZT_Status_Lab.html", import.meta.url), "utf8");
describe("MZT Status Lab", () => {
  it("contains every registry entry and identical SVG geometry", () => {
    const rows = [...lab.matchAll(/<div class="registry-row" data-registry="([^"]+)" data-code="([^"]+)" data-symbol="([^"]+)">([\s\S]*?)(?=<div class="registry-row"|<\/details>)/g)];
    expect(rows).toHaveLength(Object.values(registries).reduce((n, registry) => n + Object.keys(registry).length, 0));
    for (const [name, registry] of Object.entries(registries)) for (const [code, entry] of Object.entries(registry)) {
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
