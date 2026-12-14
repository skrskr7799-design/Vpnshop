import { statusEntry as entry, type StatusRegistry } from "../core";

export const sessionState = {
  ACTIVE: entry("Активен", "Сеанс активен.", "success", "monitor"),
  EXPIRED: entry("Истёк", "Срок сеанса истёк.", "neutral", "hourglass"),
  REVOKED: entry("Отозван", "Сеанс отозван.", "neutral", "lock"),
} as const satisfies StatusRegistry;

export const emailState = {
  VERIFIED: entry("Подтверждена", "Владение адресом электронной почты подтверждено.", "success", "mail"),
  UNVERIFIED: entry("Не подтверждена", "Владение адресом электронной почты ещё не подтверждено.", "attention", "mail"),
} as const satisfies StatusRegistry;

export const credentialState = {
  ENROLLED: entry("Подключён", "Метод безопасности подключён.", "success", "key"),
  NOT_ENROLLED: entry("Не подключён", "Метод безопасности не подключён.", "neutral", "key"),
  REVOKED: entry("Отозван", "Ключ отозван.", "neutral", "lock"),
} as const satisfies StatusRegistry;

export const staffEnrollment = {
  ENROLLED: entry("Подключён", "Второй фактор сотрудника подтверждён.", "success", "key"),
  PENDING: entry("Не подключён", "Второй фактор сотрудника ещё не подтверждён.", "neutral", "key"),
  REVIEW: entry("Нужна проверка", "Служебные учётные данные требуют проверки.", "attention", "search"),
} as const satisfies StatusRegistry;

export const identityUsability = {
  USABLE: entry("Доступен", "Способ входа доступен по текущим данным сервера.", "success", "key"),
  UNUSABLE: entry("Недоступен", "Способ входа пока нельзя использовать; проверьте необходимые условия.", "attention", "lock"),
} as const satisfies StatusRegistry;

/** Current authenticated session context, not VPN device registration. */
export const sessionContext = {
  CURRENT: entry("Текущее устройство", "Это сеанс, из которого открыт личный кабинет. Не состояние VPN-подключения.", "neutral", "monitor", {
    label: "Текущий сеанс", description: "Сеанс отмечен сервером как текущий. Не состояние VPN-подключения.",
  }),
} as const satisfies StatusRegistry;

export const staffInvitation = {
  ACTIVE: entry("Действует", "Доступно однократное принятие.", "success", "mail"),
  CONSUMED: entry("Принято", "Сотрудник принял приглашение.", "neutral", "user"),
  REPLACED: entry("Заменено", "Выдано другое приглашение.", "neutral", "mail"),
  ISSUER_INVALIDATED: entry("Полномочия утрачены", "Приглашение больше не действует.", "neutral", "lock"),
  EXPIRED: sessionState.EXPIRED,
  REVOKED: sessionState.REVOKED,
} as const satisfies StatusRegistry;

export const staffRecovery = {
  PENDING: entry("Ожидает подтверждения", "Нужно решение другого владельца.", "attention", "hourglass"),
  APPROVED: entry("Подтверждена", "Сброс подтверждён.", "success", "key"),
  CANCELED: entry("Отменена", "Запрос закрыт без подтверждения.", "neutral", "lock"),
  STALE: entry("Устарела", "Полномочия или учётные данные изменились.", "neutral", "lock"),
  EXPIRED: entry("Истекла", "Срок подтверждения истёк.", "neutral", "hourglass"),
} as const satisfies StatusRegistry;
