import { ApiError } from "../../api/ApiError";
import { authErrors } from "@vpn/shared/errors/auth";
import { lookupError, unknownError, type ErrorPresentation, type ErrorRegistry } from "@vpn/shared/errors/core";
import { accountError } from "../account/errors";

const registry: ErrorRegistry = authErrors;
export type SecurityOperation = "name" | "identity" | "password" | "email" | "sessions" | "passkeys";

/** Only the name transaction's verified rejection codes are classified as
 * definitive here. Other security writes may have changed session state. */
export function securityError(error: unknown, operation: SecurityOperation): ErrorPresentation {
  const confirmedRejection = operation === "name" && error instanceof ApiError && error.status === 409 &&
    ["MZT_NAME_TAKEN", "MZT_NAME_FIXED"].includes(error.code);
  const result = lookupError(registry, error instanceof ApiError ? error.code : undefined,
    { audience: "customer", intent: "mutation", confirmedRejection });
  if (result.outcome !== "unknown") return result;
  const descriptions: Record<SecurityOperation, string> = {
    name: "Обновите профиль и проверьте сохранённое имя перед повторным действием.",
    identity: "Проверьте подключённые способы входа перед повторным действием.",
    password: "Проверьте состояние входа. Не отправляйте новый запрос, пока результат не уточнён.",
    email: "Проверьте почту и состояние подтверждения адреса.",
    sessions: "Обновите список сеансов и проверьте, завершён ли доступ.",
    passkeys: "Проверьте список ключей доступа и состояние сеанса перед повторным действием.",
  };
  return { ...result, description: descriptions[operation] };
}

/** A proof request alone cannot execute the requested credential change. */
export function proofError(error: unknown): ErrorPresentation {
  if (error instanceof ApiError && error.status === 403 && ["REAUTH_FAILED", "REAUTH_REQUIRED"].includes(error.code)) {
    return lookupError(registry, error.code, { audience: "customer", intent: "authentication" });
  }
  return { ...unknownError({ audience: "customer", intent: "mutation" }),
    description: "Проверьте наличие подтверждения и состояние входа перед продолжением." };
}

export function securityReadError(error: unknown): ErrorPresentation {
  if (error instanceof ApiError && Object.hasOwn(registry, error.code)) {
    return lookupError(registry, error.code, { audience: "customer", intent: "read" });
  }
  return accountError(error, "read");
}
