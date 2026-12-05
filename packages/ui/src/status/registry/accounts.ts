import { statusEntry as entry, type StatusRegistry } from "../core";

export const userStatus = {
  ACTIVE: entry("Активен", "Аккаунт активен; право подписки и активация проверяются отдельно.", "success", "user"),
  BLOCKED: entry("Заблокирован", "Аккаунт заблокирован.", "danger", "lock"),
} as const satisfies StatusRegistry;

export const staffStatus = {
  ACTIVE: entry("Активен", "Учётная запись сотрудника активна.", "success", "user"),
  BLOCKED: entry("Заблокирован", "Учётная запись сотрудника заблокирована.", "danger", "lock"),
  DEACTIVATED: entry("Деактивирован", "Учётная запись сотрудника деактивирована.", "neutral", "lock"),
} as const satisfies StatusRegistry;
