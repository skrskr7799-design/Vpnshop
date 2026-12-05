import { lookupStatus, type StatusRegistry } from "@vpn/ui/status/core";
import { supportStatus, supportPriority } from "@vpn/ui/status/registry/support";
import { userStatus, staffStatus } from "@vpn/ui/status/registry/accounts";
import { accountActivation, registrationState } from "@vpn/ui/status/registry/activation";
import { orderStatus } from "@vpn/ui/status/registry/orders";
import { paymentStatus } from "@vpn/ui/status/registry/payments";
import { financeCaseStatus } from "@vpn/ui/status/registry/finance";
import { fulfillmentJob } from "@vpn/ui/status/registry/jobs";
import { subscriptionRight } from "@vpn/ui/status/registry/subscriptions";
import { deliveryStatus, linkPolicy, panelAccessStatus } from "@vpn/ui/status/registry/access";
import { offerPublication, offerSale } from "@vpn/ui/status/registry/offers";
import { panelInventory } from "@vpn/ui/status/registry/inventory";
import { sessionState } from "@vpn/ui/status/registry/security";
import { auditOutcome } from "@vpn/ui/status/registry/audit";

/** API source path and field, never the raw status code, determine the domain.
 * The admin order delivery field is a JobStatus projection, not owner deliveryStatus.
 * The generic diagnostic renderer remains separate until each source is classified.
 */
const contexts: Readonly<Record<string, Readonly<Record<string, StatusRegistry>>>> = {
  "/users": { status: userStatus, activation: accountActivation, right: subscriptionRight, subscriptionLinkPolicy: linkPolicy },
  "/users/registrations": { state: registrationState },
  "/orders": { status: orderStatus, delivery: { ...fulfillmentJob, NOT_REQUESTED: deliveryStatus.NOT_REQUESTED } },
  "/payments/attempts": { status: paymentStatus },
  "/payments/cases": { status: financeCaseStatus },
  "/jobs": { status: fulfillmentJob },
  "/staff": { status: staffStatus },
  "/support/cases": { status: supportStatus, priority: supportPriority },
  "/operations/inventory": { status: panelInventory },
  "/operations/panel-access": { status: panelAccessStatus },
  "/auth/sessions": { state: sessionState },
  "/audit": { outcome: auditOutcome },
  "/plans/publications": { status: offerPublication },
  "/plans": { isActive: offerSale },
  "order-attempts": { status: paymentStatus },
  "order-job": { status: fulfillmentJob },
  "user-coverage": { delivery: deliveryStatus },
};
export function registryForField(source: string | undefined, field: string): StatusRegistry | undefined {
  if (!source) return undefined;
  const path = source.split("?")[0] ?? source;
  if (/^\/orders\/[^/]+\/finance$/.test(path)) return field === "status" ? paymentStatus : undefined;
  if (/^\/(users|staff)\/[^/]+\/sessions$/.test(path)) return field === "state" ? sessionState : undefined;
  if (!Object.hasOwn(contexts, path)) return undefined;
  const context = contexts[path];
  return context && Object.hasOwn(context, field) ? context[field] : undefined;
}
export function contextualStatus(source: string | undefined, field: string, value: unknown) {
  const registry = registryForField(source, field);
  return registry ? lookupStatus(registry, field === "isActive" && typeof value === "boolean" ? value ? "ACTIVE" : "INACTIVE" : value, "admin") : undefined;
}
export function contextualCaption(source: string | undefined, field: string, value: string): string | undefined {
  return contextualStatus(source, field, value)?.label;
}
export function nestedStatusSource(source: string | undefined, field: string) {
  if (source === "/orders" && field === "attempts") return "order-attempts";
  if (source === "/orders" && field === "job") return "order-job";
  if (source === "/users" && field === "coverage") return "user-coverage";
  return undefined;
}
