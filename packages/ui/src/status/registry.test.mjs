import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { lookupStatus, getStatus } from "./core";
import { statusToneTokens } from "./tokens";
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
import { supportStatus as supportSchema, supportPriority as prioritySchema } from "../../../shared/src/schemas/support";
import { ownerOrderSummarySchema, subscriptionSummarySchema } from "../../../shared/src/schemas/account";
import { paymentAttemptSchema } from "../../../shared/src/schemas/commerce";
const prisma = readFileSync(new URL("../../../../apps/api/prisma/schema.prisma", import.meta.url), "utf8");
const persisted = { UserStatus: userStatus, OrderStatus: orderStatus, PaymentStatus: paymentStatus,
  PaymentCaseStatus: financeCaseStatus, JobStatus: fulfillmentJob, OfferPublicationStatus: offerPublication,
  SupportStatus: supportStatus, PanelAccessStatus: panelAccessStatus, PanelInventoryStatus: panelInventory,
  AudienceDelivery: audienceDelivery, SupportPriority: supportPriority };
const registries = { staffEnrollment, identityUsability, metricAttention, panelAdoption, supportStatus, supportPriority, orderStatus, orderState, paymentStatus, paymentAttemptStatus, refundApprovalStatus, financeCaseStatus, moneyStatus, subscriptionRight, subscriptionWarning, deliveryStatus, panelAccessStatus, connectionState, linkPolicy, userStatus, staffStatus, registrationState, accountActivation, sessionState, emailState, credentialState, offerPublication, offerSale, fulfillmentJob, observationState, integrationConfig, featureAvailability, panelInventory, audienceDelivery, noticeReadState, audienceResult, auditOutcome };
const keys = registry => Object.keys(registry).sort();
describe("MZT status registry", () => {
  it.each(Object.entries(persisted))("matches Prisma enum %s exactly", (name, registry) => {
    const body = prisma.match(new RegExp("enum " + name + " \\{([^}]+)\\}"))?.[1];
    expect(body).toBeTruthy();
    const codes = body.split("\n").map(line => line.replace(/\/\/.*$/, "").trim()).filter(Boolean).sort();
    expect(keys(registry)).toEqual(codes);
  });
  it("covers live shared DTO schemas exactly", () => {
    for (const [registry, schema] of [
      [supportStatus, supportSchema], [supportPriority, prioritySchema],
      [orderStatus, ownerOrderSummarySchema.shape.orderStatus],
      [orderState, ownerOrderSummarySchema.shape.orderState],
      [moneyStatus, ownerOrderSummarySchema.shape.moneyStatus],
      [deliveryStatus, ownerOrderSummarySchema.shape.deliveryStatus],
      [subscriptionRight, subscriptionSummarySchema.shape.subscription.unwrap().shape.rightStatus],
    ]) expect(keys(registry)).toEqual([...schema.options].sort());
    expect(keys(paymentAttemptStatus)).toEqual([...paymentAttemptSchema.shape.status.options, "LEGACY"].sort());
  });
  it.each(Object.entries(registries))("has complete short copy and tone tokens for %s", (_, registry) => {
    for (const code of Object.keys(registry)) for (const audience of ["customer", "admin"]) {
      const value = lookupStatus(registry, code, audience);
      expect(value.known).toBe(true);
      expect(value.label.trim()).not.toBe("");
      expect(value.label.length).toBeLessThanOrEqual(24);
      expect(value.description.length).toBeGreaterThan(value.label.length);
      expect(value.symbol).toBeTruthy();
      expect(statusToneTokens[value.tone]).toBeTruthy();
    }
  });
  it("resolves by context and audience", () => {
    expect(getStatus(supportStatus, "OPEN").label).toBe("Ожидание");
    expect(getStatus(supportStatus, "OPEN", "admin").label).toBe("Ждёт поддержки");
    expect(getStatus(supportStatus, "WAITING_CUSTOMER").label).toBe("Нужен ответ");
    expect(getStatus(supportStatus, "WAITING_CUSTOMER", "admin").label).toBe("Ждёт клиента");
    expect(getStatus(orderState, "OPEN").label).toBe("Открыт");
    expect(getStatus(financeCaseStatus, "OPEN").tone).toBe("attention");
    expect(getStatus(userStatus, "ACTIVE").label).toBe("Активен");
    expect(getStatus(subscriptionRight, "ACTIVE").label).toBe("Активна");
  });
  it("preserves uncertainty, legacy and separate confirmation boundaries", () => {
    expect(getStatus(paymentStatus, "UNKNOWN").tone).toBe("attention");
    expect(getStatus(fulfillmentJob, "DONE").tone).toBe("neutral");
    expect(getStatus(fulfillmentJob, "CONFIRMED").tone).toBe("success");
    expect(getStatus(orderStatus, "PAID").symbol).not.toBe(getStatus(orderStatus, "FULFILLED").symbol);
    expect(getStatus(integrationConfig, "CONFIGURED_UNVERIFIED").tone).not.toBe("success");
    expect(getStatus(supportStatus, "CLOSED").symbol).not.toBe(getStatus(supportStatus, "RESOLVED").symbol);
  });
  it.each([undefined, null, 1, "FUTURE", "toString", "__proto__", "constructor"])("safely falls back for %s", input => {
    expect(lookupStatus(supportStatus, input)).toMatchObject({ known: false, tone: "neutral", symbol: "unknown", label: "Неизвестно" });
  });
});
