import type { IconName } from "@vpn/ui";
import type { ActionImpact } from "@vpn/ui/actions";

// Presentation only: authorization and confirmation remain governed by adminCommandPolicy.
const icons: Readonly<Partial<Record<string, IconName>>> = {
  "plan.create": "plus",
  "segment.create": "plus",
  "plan.update": "edit",
  "settings.update": "edit",
  "staff.profile": "edit",
  "plan.publish": "check",
  "user.activate": "check",
  "inventory.apply_candidates": "check",
  "user.registration.activate": "check",
  "plan.schedule": "clock",
  "subscription.compensate": "clock",
  "plan.cancel_schedule": "stop",
  "inventory.cancel": "stop",
  "inventory.cancel_adoption": "stop",
  "plan.retire_offer": "archive",
  "plan.retire": "archive",
  "segment.archive": "archive",
  "user.panel_access.recheck": "refresh",
  "user.panel_access.reset_budget": "refresh",
  "user.reconcile_access": "refresh",
  "order.reconcile": "refresh",
  "job.requeue": "refresh",
  "user.subscription_link_policy": "key",
  "user.password.set": "key",
  "staff.password.reset": "key",
  "settings.subscription_link_policy": "key",
  "user.hold": "pause",
  "user.release_hold": "play",
  "inventory.start": "play",
  "user.binding_review": "shield",
  "staff.role": "shield",
  "staff.totp.reset": "shield",
  "staff.totp.request": "shield",
  "staff.totp.approve": "shield",
  "staff.self.totp.disable": "shield",
  "staff.self.totp.enroll": "shield",
  "refund.approve": "money",
  "refund.request": "money",
  "staff.invite": "mail",
  "user.password.send_reset": "mail",
  "staff.create": "userPlus",
  "user.create": "userPlus",
  "staff.sessions.revoke": "out",
  "user.sessions.revoke": "out",
  "staff.session.revoke": "out",
  "settings.registration": "users",
  "inventory.adopt_candidate": "users",
  "user.notice.send": "send",
  "support.reply": "send",
  "audience.apply": "send",
  "user.registration.cancel": "close",
  "payment.case_review": "receipt",
  "support.action": "support",
  "audience.preview": "eye"
};
const disruptive = new Set([
  "plan.cancel_schedule",
  "plan.retire_offer",
  "plan.retire",
  "user.hold",
  "staff.profile",
  "staff.role",
  "staff.password.reset",
  "staff.totp.reset",
  "staff.sessions.revoke",
  "user.sessions.revoke",
  "staff.self.totp.disable",
  "inventory.cancel",
  "inventory.cancel_adoption",
  "user.registration.cancel",
  "staff.session.revoke",
  "segment.archive"
]);
export function commandPresentation(operation: string, payload: Readonly<Record<string, unknown>> = {}): { icon: IconName; danger: boolean; impact?: ActionImpact } {
  if (operation === "staff.totp.request") return { icon: "shield", danger: false, impact: "attention" };
  if (operation === "user.account_status" || operation === "staff.status") {
    return payload.status === "ACTIVE" ? { icon: "unlock", danger: false } : { icon: "lock", danger: true };
  }
  if (operation === "user.panel_access.request") return { icon: payload.kind === "ROTATE" ? "key" : "unlink", danger: true };
  if (operation === "subscription.change") {
    return payload.kind === "EXTEND" ? { icon: "plus", danger: false } :
      payload.kind === "SHORTEN" ? { icon: "minus", danger: true } : { icon: "monitor", danger: false };
  }
  if (operation === "audience.apply" && payload.kind === "REVOKE_SESSIONS") return { icon: "out", danger: true };
  if (operation === "audience.apply" && payload.kind === "COMPENSATE") return { icon: "clock", danger: false };
  return { icon: Object.prototype.hasOwnProperty.call(icons, operation) ? icons[operation]! : "terminal", danger: disruptive.has(operation) };
}
