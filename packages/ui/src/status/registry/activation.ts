import { statusEntry as entry, type StatusRegistry } from "../core";

export const registrationState = {
  AWAITING_PASSWORD: entry("Нужен пароль", "Для завершения регистрации требуется установить пароль.", "attention", "key"),
  AWAITING_REVIEW: entry("На проверке", "Заявка ожидает проверки сотрудником.", "waiting", "user"),
  EMAIL_CONFIRMATION: entry("Ждёт письма", "Ожидается подтверждение электронной почты.", "waiting", "mail"),
} as const satisfies StatusRegistry;

export const accountActivation = {
  PENDING: entry("Ждёт активации", "Аккаунт ещё требует активации.", "attention", "clock"),
  MANUAL: entry("Ручная", "Аккаунт активирован вручную.", "success", "check"),
  ACTIVE: entry("Активирован", "Активация аккаунта завершена.", "success", "check"),
} as const satisfies StatusRegistry;
