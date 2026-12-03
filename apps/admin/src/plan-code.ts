/** A draft-local code from a cryptographically random UUID. It does not depend on a translated name. */
export function createDraftPlanCode(uuid: string): string {
  const compact = uuid.toLowerCase().replaceAll("-", "");
  if (!/^[0-9a-f]{32}$/.test(compact)) throw new Error("Invalid draft UUID");
  return "plan-" + compact.slice(0, 20);
}
