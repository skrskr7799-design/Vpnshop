/** Authorization is still decided by the Admin API. This metadata also drives command forms. */
const routine = new Set([
  "audience.preview", "segment.create", "segment.archive", "plan.create", "user.create", "user.activate", "user.registration.activate",
  "user.registration.cancel", "support.reply", "support.action", "settings.update",
]);
const withoutReason = new Set([
  "staff.password.reset", "staff.self.password.change", "staff.sessions.revoke", "staff.session.revoke",
  "staff.passkey.revoke", "staff.passkeys.revoke", "staff.invite.revoke",
  "user.session.revoke", "user.sessions.revoke", "user.passkey.revoke", "user.passkeys.revoke",
  "staff.create", "staff.invite", "user.password.set", "user.password.send_reset",
]);

export function adminCommandPolicy(operation: string, payload: unknown = {}) {
  if (operation === "user.registration.activate" && typeof payload === "object" && payload !== null &&
      "activationPolicyVersion" in payload) return { stepUp: true, reason: true };
  const draft = operation === "plan.update" && typeof payload === "object" && payload !== null && !("isActive" in payload);
  if (draft || routine.has(operation)) return { stepUp: false, reason: false };
  return { stepUp: true, reason: !withoutReason.has(operation) };
}
