/** Presentation only. Never use these values to authorize, confirm, or retry an operation. */
export type ActionPriority = "primary" | "secondary" | "quiet";
export type ActionImpact = "ordinary" | "attention" | "critical";
export type ActionVariant = ActionPriority | "attention" | "danger";
export type ActionCluster = "individual" | "unified" | "hybrid";

export function actionVariant(priority: ActionPriority, impact: ActionImpact = "ordinary"): ActionVariant {
  return impact === "critical" ? "danger" : impact === "attention" ? "attention" : priority;
}
