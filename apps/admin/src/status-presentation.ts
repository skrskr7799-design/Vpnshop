import { staffEnrollment, staffInvitation, staffRecovery } from "@vpn/ui/status/registry/security";
import { panelAdoption } from "@vpn/ui/status/registry/inventory";
import { observationState, integrationConfig, featureAvailability } from "@vpn/ui/status/registry/services";
import { credentialState, emailState } from "@vpn/ui/status/registry/security";
import { refundApprovalStatus } from "@vpn/ui/status/registry/payments";
import { audienceDelivery } from "@vpn/ui/status/registry/notifications";
import { audienceResult } from "@vpn/ui/status/registry/audiences";
import { lookupStatus, type StatusRegistry } from "@vpn/ui/status/core";
import { supportStatus, supportPriority } from "@vpn/ui/status/registry/support";
import { userStatus, staffLifecycle } from "@vpn/ui/status/registry/accounts";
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
  "/subscriptions": { right: subscriptionRight, delivery: deliveryStatus },
  "/users": { status: userStatus, activation: accountActivation, right: subscriptionRight, subscriptionLinkPolicy: linkPolicy, emailVerified: emailState },
  "/users/registrations": { state: registrationState },
  "/orders": { status: orderStatus, delivery: { ...fulfillmentJob, NOT_REQUESTED: deliveryStatus.NOT_REQUESTED } },
  "/payments/attempts": { status: paymentStatus },
  "/payments/cases": { status: financeCaseStatus },
  "/jobs": { status: fulfillmentJob },
  "/staff/invitations": { status: staffInvitation },
  "/staff": { status: staffLifecycle, enrollmentState: staffEnrollment },
  "panel-adoption": { adoptionState: panelAdoption, status: panelAdoption },
  "refund-intent": { status: refundApprovalStatus },
  "audience-notice": { status: audienceDelivery },
  "audience-compensation": { status: { COMPENSATED: audienceResult.COMPENSATED, ALREADY_COMPENSATED: audienceResult.ALREADY_COMPENSATED, INELIGIBLE: audienceResult.INELIGIBLE, CHANGED: audienceDelivery.CHANGED } },
  "audience-sessions": { status: { REVOKED: audienceResult.REVOKED, CHANGED: audienceDelivery.CHANGED } },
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
  if (/^\/staff\/[^/]+\/resets$/.test(path)) return field === "status" ? staffRecovery : undefined;
  if (/^\/operations\/inventory\/[^/]+\/findings$/.test(path)) return field === "adoptionState" ? panelAdoption : undefined;
  if (/^\/orders\/[^/]+\/refunds$/.test(path)) return field === "status" ? refundApprovalStatus : undefined;
  if (/^\/orders\/[^/]+\/finance$/.test(path)) return field === "status" ? paymentStatus : undefined;
  if (/^\/(users|staff)\/[^/]+\/sessions$/.test(path)) return field === "state" ? sessionState : undefined;
  if (!Object.hasOwn(contexts, path)) return undefined;
  const context = contexts[path];
  return context && Object.hasOwn(context, field) ? context[field] : undefined;
}
export function contextualStatus(source: string | undefined, field: string, value: unknown) {
  const registry = registryForField(source, field);
  if (!registry) return undefined;
  const code = field === "isActive" && typeof value === "boolean" ? value ? "ACTIVE" : "INACTIVE"
    : field === "emailVerified" && typeof value === "boolean" ? value ? "VERIFIED" : "UNVERIFIED" : value;
  return lookupStatus(registry, code, "admin");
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

/** Configuration permission does not assert operational health. */
export function serviceConfiguration(value: unknown, kind: "feature" | "integration" | "maintenance") {
  if (kind === "integration") return lookupStatus(integrationConfig, value, "admin");
  return lookupStatus(featureAvailability, value === true ? kind === "maintenance" ? "MAINTENANCE" : "ENABLED" : value === false ? "DISABLED" : undefined, "admin");
}
export function observationPresentation(state: unknown, reason: unknown) {
  return reason === "PANEL_DISABLED" ? lookupStatus(integrationConfig, "DISABLED", "admin") : lookupStatus(observationState, state, "admin");
}
export function permissionPresentation(value: unknown) {
  return lookupStatus(linkPolicy, value === true ? "ALLOW" : value === false ? "DENY" : undefined, "admin");
}
export function secondFactorPresentation(value: boolean) {
  return lookupStatus(credentialState, value ? "ENROLLED" : "NOT_ENROLLED", "admin");
}
export function emailPresentation(value: unknown) {
  return lookupStatus(emailState, value === true ? "VERIFIED" : value === false ? "UNVERIFIED" : undefined, "admin");
}
export function audienceStatusSource(operation: unknown) {
  return operation === "COMPENSATE" ? "audience-compensation" : operation === "REVOKE_SESSIONS" ? "audience-sessions" : operation === "SERVICE" || operation === "MARKETING" ? "audience-notice" : undefined;
}
/** Explicit command result domains; unclassified command fields stay diagnostic, not inferred from raw code. */
export function commandStatusSource(operation: string): string | undefined {
  if (operation === "refund.request" || operation === "refund.approve") return "refund-intent";
  if (operation === "plan.schedule" || operation === "plan.cancel_schedule") return "/plans/publications";
  if (operation === "payment.case_review") return "/payments/cases";
  if (["staff.status","staff.archive","staff.unarchive","staff.restore"].includes(operation)) return "/staff";
  if (operation === "inventory.start" || operation === "inventory.cancel") return "/operations/inventory";
  if (operation === "inventory.adopt_candidate") return "panel-adoption";
  if (operation === "user.panel_access.recheck" || operation === "user.panel_access.request") return "/operations/panel-access";
  return undefined;
}
