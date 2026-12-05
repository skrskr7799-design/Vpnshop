import type { OwnerOrderSummary, OwnerSubscription } from "@vpn/shared";
import { getStatus } from "@vpn/ui/status/core";
import { subscriptionRight, subscriptionWarning } from "@vpn/ui/status/registry/subscriptions";
import { connectionState, deliveryStatus } from "@vpn/ui/status/registry/access";
import { moneyStatus } from "@vpn/ui/status/registry/finance";

type Right = NonNullable<OwnerSubscription["subscription"]>["rightStatus"];
type Delivery = OwnerOrderSummary["deliveryStatus"] | null;

/** Presentation only: entitlement, payment and delivery are not interchangeable. */
export function subscriptionHeroStatus(right: Right | undefined, delivery: Delivery, expiring: boolean, money?: OwnerOrderSummary["moneyStatus"]) {
  if (!right) return money ? getStatus(moneyStatus, money) : getStatus(subscriptionRight, "EMPTY");
  if (right !== "ACTIVE") return getStatus(subscriptionRight, right);
  if (delivery !== "READY") return delivery ? getStatus(deliveryStatus, delivery) : getStatus(connectionState, "NOT_READY");
  return expiring ? getStatus(subscriptionWarning, "EXPIRING") : getStatus(subscriptionRight, right);
}

/** Existing ready flag is the only source of READY for a link; no authorization changes. */
export function connectionPresentation(right: Right | undefined, delivery: Delivery, rotating: boolean, allowed: boolean, ready: boolean) {
  if (!right || right === "EMPTY") return getStatus(connectionState, "EMPTY");
  if (right === "HELD" || right === "EXPIRED" || right === "SCHEDULED") return getStatus(connectionState, right);
  if (right === "LEGACY_REVIEW") return getStatus(subscriptionRight, right);
  if (rotating) return getStatus(connectionState, "ROTATING");
  if (!allowed) return getStatus(connectionState, "LINK_DISABLED");
  if (ready && delivery === "READY") return getStatus(connectionState, "READY");
  return getStatus(connectionState, delivery === "REVIEW" ? "REVIEW" : "NOT_READY");
}

/** Detail shows entitlement and link policy separately from observed delivery; rotation is checked in ConnectionCard. */
export function subscriptionConnectionStatus(right: Right, delivery: Delivery, allowed?: boolean) {
  if (right !== "ACTIVE") return getStatus(subscriptionRight, right);
  if (allowed === false) return getStatus(connectionState, "LINK_DISABLED");
  return delivery ? getStatus(deliveryStatus, delivery) : getStatus(connectionState, "NOT_READY");
}
