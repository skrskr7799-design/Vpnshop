import { expect, it } from "vitest";
import { passkeyError } from "./passkey-error";

const fallback = () => "fallback";
const namedError = (name: string) => Object.assign(new Error(), { name });

it("separates known cancellation, timeout, unsupported and duplicate passkey errors", () => {
  expect(passkeyError(namedError("AbortError"), fallback)).toMatch(/отменено/);
  expect(passkeyError(namedError("TimeoutError"), fallback)).toMatch(/истекло/);
  expect(passkeyError(namedError("ERROR_BROWSER_NOT_SUPPORTED"), fallback)).toMatch(/браузере/);
  expect(passkeyError(namedError("ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED"), fallback)).toMatch(/уже добавлен/);
  expect(passkeyError(new Error("opaque browser error", { cause: namedError("NotAllowedError") }), fallback))
    .toMatch(/диалог закрыт или время ожидания истекло/);
});

it("displays a safe request ID on temporary failures and omits arbitrary diagnostics", () => {
  const requestId = "54803aef-ff80-48e1-81ee-9612d2d2c139";
  expect(passkeyError(Object.assign(new Error("private detail"), { status: 500, requestId }), fallback)).toContain(requestId);
  expect(passkeyError(Object.assign(new Error("private detail"), { status: 500, requestId: "<unsafe>" }), fallback))
    .toBe("Сервис ключей доступа временно недоступен. Попробуйте позже.");
});
