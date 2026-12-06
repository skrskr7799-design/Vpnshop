/** Presentation-only foundation. Never use this contract to authorize or replay an operation. */
export type ErrorAudience = "customer" | "admin";
export type ErrorIntent = "read" | "mutation" | "authentication";
export type ErrorOutcome = "not-applicable" | "rejected" | "unknown";
export type ErrorKind = "validation" | "conflict" | "restriction" | "authentication" |
  "availability" | "cancelled" | "uncertain" | "unknown";
export type ErrorRecovery = "correct-input" | "refresh" | "reauthenticate" | "check-result" |
  "retry-read" | "wait" | "contact-support" | "restart" | "none";
export type ErrorTone = "waiting" | "working" | "attention" | "danger" | "neutral";
export type ErrorCopy = Readonly<{ title: string; description: string }>;
export type ErrorPresentation = Readonly<ErrorCopy & {
  kind: ErrorKind; tone: ErrorTone; recovery: ErrorRecovery; outcome: ErrorOutcome;
}>;
/** Rejection must be supported by the specific operation contract, not inferred from HTTP status. */
export type ErrorContext = Readonly<{
  audience: ErrorAudience; intent: ErrorIntent; confirmedRejection?: boolean;
}>;
export function errorOutcome(context: ErrorContext): ErrorOutcome {
  return context.intent !== "mutation" ? "not-applicable" : context.confirmedRejection === true ? "rejected" : "unknown";
}
/** Generic fallback receives no raw error content. In particular it cannot leak codes or provider messages. */
export function unknownError(context: ErrorContext): ErrorPresentation {
  const outcome = errorOutcome(context);
  if (outcome === "unknown") return {
    kind: "uncertain", tone: "waiting", recovery: "check-result", outcome,
    title: "Результат не подтверждён",
    description: "Проверьте состояние операции перед повторным действием.",
  };
  if (context.intent === "read") return {
    kind: "unknown", tone: "attention", recovery: "retry-read", outcome,
    title: "Не удалось загрузить данные",
    description: "Попробуйте обновить данные.",
  };
  if (context.intent === "authentication") return {
    kind: "unknown", tone: "attention", recovery: "restart", outcome,
    title: "Не удалось подтвердить вход",
    description: "Проверьте состояние входа и начните заново при необходимости.",
  };
  return {
    kind: "unknown", tone: "attention", recovery: "refresh", outcome,
    title: "Действие отклонено",
    description: "Обновите данные и проверьте условия операции.",
  };
}

/** Definitions describe meaning, not proof that a mutation had no side effects. */
export type ErrorDefinition = Readonly<ErrorCopy & { kind: ErrorKind; tone: ErrorTone; recovery: ErrorRecovery }>;
export type ErrorRegistry = Readonly<Record<string, ErrorDefinition>>;
export function lookupError(registry: ErrorRegistry, code: unknown, context: ErrorContext): ErrorPresentation {
  // Even a familiar code cannot prove the outcome of a write without operation-specific evidence.
  const outcome = errorOutcome(context);
  if (outcome === "unknown" || typeof code !== "string" || !Object.hasOwn(registry, code)) return unknownError(context);
  const definition = registry[code];
  if (!definition) return unknownError(context);
  // A failed read has no mutation outcome to reconcile. Preserve specific
  // availability copy for feature-level errors; project generic service errors
  // into safe read-only recovery without changing write certainty.
  if (context.intent === "read" && definition.kind === "availability" &&
      (code === "INTERNAL" || code === "DRAINING" || code === "UNAVAILABLE")) {
    return { ...definition, outcome, recovery: "retry-read",
      title: "Не удалось загрузить данные",
      description: code === "DRAINING" ? "Сервис обновляется. Попробуйте обновить данные позднее."
        : "Сервис временно недоступен. Попробуйте обновить данные позднее." };
  }
  return { ...definition, outcome };
}
