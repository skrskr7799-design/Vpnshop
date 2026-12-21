import type { IconName } from "@vpn/ui";
import type { ComponentType } from "react";
import { PlusIcon, EditIcon, CheckIcon, StopIcon, ArchiveIcon, RefreshIcon, PauseIcon, PlayIcon, SendIcon, XIcon, EyeIcon, TerminalSquareIcon, RefundIcon, CardIcon, CalendarClockIcon, CalendarPlusIcon, CalendarMinusIcon, MonitorIcon, LogOutIcon, PasswordIcon, UserCogIcon, SearchIcon, ShieldLockIcon, ShieldCheckIcon, ShieldOffIcon, UnlockIcon, LockIcon, KeyIcon, TicketIcon, MailIcon, UserPlusIcon, UsersIcon } from "@vpn/ui/atelier";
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
  "job.managed_create": "plus",
  "user.subscription_link_policy": "key",
  "user.password.set": "key",
  "staff.password.reset": "key",
  "staff.archive": "lock",
  "staff.unarchive": "shield",
  "staff.restore": "key",
  "staff.invite.revoke": "mail",
  "staff.self.password.change": "key",
  "staff.passkey.revoke": "key",
  "staff.passkeys.revoke": "key",
  "staff.totp.cancel": "shield",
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
  "user.session.revoke": "out",
  "user.passkey.revoke": "key",
  "user.passkeys.revoke": "key",
  "staff.session.revoke": "out",
  "settings.commercial_creation": "key",
  "settings.legacy_adoption": "key",
  "settings.account_policy": "shield",
  "user.identity_limits": "shield",
  "user.contact_review": "refresh",
  "settings.registration_activation": "shield",
  "settings.registration": "users",
  "inventory.adopt_candidate": "users",
  "inventory.reject_candidate": "stop",
  "inventory.reopen_candidate": "users",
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
  "staff.archive",
  "staff.restore",
  "staff.invite.revoke",
  "staff.self.password.change",
  "staff.passkey.revoke",
  "staff.passkeys.revoke",
  "staff.totp.cancel",
  "staff.totp.reset",
  "staff.sessions.revoke",
  "user.sessions.revoke",
  "user.session.revoke",
  "user.passkey.revoke",
  "user.passkeys.revoke",
  "staff.self.totp.disable",
  "inventory.cancel",
  "inventory.cancel_adoption",
  "user.registration.cancel",
  "staff.session.revoke",
  "segment.archive"
]);
/** Reviewed server lifecycle effects; this is explanatory copy, not an eligibility or policy check. */
export function staffLifecycleReview(operation: string): { next: "ARCHIVED" | "DEACTIVATED" | "ACTIVE"; description: string } | undefined {
  switch (operation) {
    case "staff.archive": return { next:"ARCHIVED", description:"Учётная запись переместится в архив. Доступ останется закрытым." };
    case "staff.unarchive": return { next:"DEACTIVATED", description:"Сотрудник вернётся в список деактивированных. Доступ останется закрытым." };
    case "staff.restore": return { next:"ACTIVE", description:"Сотрудник получит возможность войти с новым временным паролем на 24 часа. Прежние сеансы не восстановятся." };
    default: return undefined;
  }
}
export function commandPresentation(operation: string, payload: Readonly<Record<string, unknown>> = {}): { icon: IconName; danger: boolean; impact?: ActionImpact } {
  if (operation === "settings.registration_activation" || operation === "user.registration.activate" && "activationPolicyVersion" in payload)
    return { icon: operation === "settings.registration_activation" ? "shield" : "check", danger: false, impact: "attention" };
  if (operation === "user.contact_review") return { icon: "refresh", danger: false, impact: "attention" };
  if (operation === "staff.totp.request") return { icon: "shield", danger: false, impact: "attention" };
  if (operation === "user.account_status" || operation === "staff.status") {
    return payload.status === "ACTIVE" ? { icon: "unlock", danger: false } : { icon: "lock", danger: true };
  }
  if (operation === "user.panel_access.request") return { icon: payload.kind === "ROTATE" ? "key" : "unlink", danger: true };
  if (operation === "subscription.initial" || operation === "job.managed_create") return { icon: "plus", danger: false, impact: "attention" };
  if (operation === "subscription.change") {
    return payload.kind === "EXTEND" ? { icon: "plus", danger: false } :
      payload.kind === "SHORTEN" ? { icon: "minus", danger: true } : { icon: "monitor", danger: false };
  }
  if (operation === "audience.apply" && payload.kind === "REVOKE_SESSIONS") return { icon: "out", danger: true };
  if (operation === "audience.apply" && payload.kind === "COMPENSATE") return { icon: "clock", danger: false };
  return { icon: Object.prototype.hasOwnProperty.call(icons, operation) ? icons[operation]! : "terminal", danger: disruptive.has(operation) };
}

// RF-04 A02: contextual glyphs only. The existing presentation contract still
// owns severity and fallback keys; do not infer domain glyphs from those keys.
// RF-04B: all declared operation contexts are now covered; explicit unlink remains original.
const systemGlyphs: Readonly<Partial<Record<string, ComponentType<{ size?: number }>>>> = {
  "plan.create": PlusIcon,
  "segment.create": PlusIcon,
  "plan.update": EditIcon,
  "settings.update": EditIcon,
  "staff.profile": EditIcon,
  "plan.publish": CheckIcon,
  "user.activate": CheckIcon,
  "inventory.apply_candidates": CheckIcon,
  "user.registration.activate": CheckIcon,
  "plan.cancel_schedule": StopIcon,
  "inventory.cancel": StopIcon,
  "inventory.cancel_adoption": StopIcon,
  "plan.retire_offer": ArchiveIcon,
  "plan.retire": ArchiveIcon,
  "segment.archive": ArchiveIcon,
  "user.panel_access.recheck": RefreshIcon,
  "user.panel_access.reset_budget": RefreshIcon,
  "user.reconcile_access": RefreshIcon,
  "order.reconcile": RefreshIcon,
  "job.requeue": RefreshIcon,
  "job.managed_create": CalendarPlusIcon,
  "user.hold": PauseIcon,
  "user.release_hold": PlayIcon,
  "inventory.start": PlayIcon,
  "user.notice.send": SendIcon,
  "support.reply": SendIcon,
  "audience.apply": SendIcon,
  "user.registration.cancel": XIcon,
  "audience.preview": EyeIcon,
  "refund.approve": RefundIcon,
  "refund.request": RefundIcon,
  "payment.case_review": CardIcon,
  "plan.schedule": CalendarClockIcon,
  "subscription.initial": CalendarPlusIcon,
  "subscription.compensate": CalendarPlusIcon,
  "staff.sessions.revoke": LogOutIcon,
  "user.sessions.revoke": LogOutIcon,
  "user.session.revoke": LogOutIcon,
  "user.passkey.revoke": KeyIcon,
  "user.passkeys.revoke": KeyIcon,
  "staff.session.revoke": LogOutIcon,
  "user.password.set": PasswordIcon,
  "staff.password.reset": PasswordIcon,
  "staff.archive": ArchiveIcon,
  "staff.unarchive": RefreshIcon,
  "staff.restore": PasswordIcon,
  "staff.invite.revoke": XIcon,
  "staff.self.password.change": PasswordIcon,
  "staff.passkey.revoke": KeyIcon,
  "staff.passkeys.revoke": KeyIcon,
  "staff.totp.cancel": XIcon,
  "staff.role": UserCogIcon,
  "user.binding_review": SearchIcon,
  "staff.totp.request": ShieldLockIcon,
  "staff.self.totp.enroll": ShieldLockIcon,
  "staff.totp.approve": ShieldCheckIcon,
  "staff.totp.reset": RefreshIcon,
  "staff.self.totp.disable": ShieldOffIcon,
  "user.subscription_link_policy": KeyIcon,
  "settings.subscription_link_policy": KeyIcon,
  "staff.invite": MailIcon,
  "user.password.send_reset": MailIcon,
  "staff.create": UserPlusIcon,
  "user.create": UserPlusIcon,
  "settings.commercial_creation": KeyIcon,
  "settings.legacy_adoption": KeyIcon,
  "settings.account_policy": ShieldCheckIcon,
  "user.identity_limits": ShieldCheckIcon,
  "user.contact_review": RefreshIcon,
  "settings.registration_activation": ShieldCheckIcon,
  "settings.registration": UserPlusIcon,
  "inventory.adopt_candidate": UsersIcon,
  "inventory.reject_candidate": StopIcon,
  "inventory.reopen_candidate": UsersIcon,
};
export function commandGlyph(operation: string, payload: Readonly<Record<string, unknown>> = {}): IconName | ComponentType<{ size?: number }> {
  const legacy = commandPresentation(operation, payload).icon;
  // F20–F23 override generic plus/minus/clock without changing command policy.
  if (operation === "subscription.change") return payload.kind === "EXTEND" ? CalendarPlusIcon : payload.kind === "SHORTEN" ? CalendarMinusIcon : MonitorIcon;
  if (operation === "audience.apply" && payload.kind === "COMPENSATE") return CalendarPlusIcon;
  if (operation === "audience.apply" && payload.kind === "REVOKE_SESSIONS") return LogOutIcon;
  if (operation === "user.account_status" || operation === "staff.status") return payload.status === "ACTIVE" ? UnlockIcon : LockIcon;
  if (operation === "user.panel_access.request" && payload.kind === "ROTATE") return KeyIcon;
  if (operation === "support.action") return TicketIcon;
  if (Object.prototype.hasOwnProperty.call(systemGlyphs, operation)) return systemGlyphs[operation]!;
  return legacy === "terminal" ? TerminalSquareIcon : legacy;
}
