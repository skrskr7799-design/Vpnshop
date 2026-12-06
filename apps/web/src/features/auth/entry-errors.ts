import { ApiError } from "../../api/ApiError";
import { authErrors } from "@vpn/shared/errors/auth";
import { lookupError, unknownError, type ErrorPresentation, type ErrorRegistry } from "@vpn/shared/errors/core";

export type EntryOperation = "register" | "activation" | "forgot" | "reset" | "verify";
const registry: ErrorRegistry = authErrors;
const rejection: Partial<Record<EntryOperation, Readonly<Record<string, number>>>> = {
  register: { REGISTRATION_CLOSED: 403, MZT_NAME_TAKEN: 409 },
  reset: { INVALID_TOKEN: 400 },
  verify: { INVALID_TOKEN: 400, UNAUTHENTICATED: 401, VERIFICATION_SESSION_REQUIRED: 401 },
};

/** Only the current request's rejection is established; a one-time link may
 * have been consumed successfully by an earlier request. No account enumeration. */
export function entryError(error: unknown, operation: EntryOperation): ErrorPresentation {
  const confirmedRejection = error instanceof ApiError && Object.hasOwn(rejection[operation] ?? {}, error.code) &&
    rejection[operation]?.[error.code] === error.status;
  const context = { audience: "customer", intent: "mutation", confirmedRejection } as const;
  const result = error instanceof ApiError ? lookupError(registry, error.code, context) : unknownError(context);
  if (result.outcome === "rejected" && error instanceof ApiError) {
    if (error.code === "INVALID_TOKEN") return { ...result, title: "Ссылка не работает",
      description: "Ссылка недействительна, устарела или уже использована. Проверьте результат предыдущего действия перед запросом новой ссылки." };
    if (operation === "verify" && ["UNAUTHENTICATED","VERIFICATION_SESSION_REQUIRED"].includes(error.code)) return {
      ...result, title: "Требуется вход", description: "Для добавления адреса откройте ссылку в браузере, где запросили подтверждение. При необходимости запросите новую ссылку в кабинете.",
    };
    return result;
  }
  const description: Record<EntryOperation, string> = {
    register: "Проверьте почту или уточните состояние заявки у оператора перед повторной регистрацией.",
    activation: "Проверьте почту, включая папку «Спам», перед повторным запросом подтверждения.",
    forgot: "Проверьте почту, включая папку «Спам», перед повторным запросом ссылки.",
    reset: "Проверьте, действует ли новый пароль. При необходимости запросите новую ссылку.",
    verify: "Проверьте состояние подтверждения адреса в кабинете или уточните его у оператора.",
  };
  return { ...result, description: description[operation] };
}
