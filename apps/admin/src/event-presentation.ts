import type { StatusSymbol } from "@vpn/ui/status/core";

const auditActionNames: Record<string, string> = {
  "support.action": "Действие с обращением", "support.reply": "Ответ на обращение",
  "admin.login": "Вход в админ-панель", "admin.login.password_ok": "Пароль проверен",
  "plan.publish": "Публикация тарифа", "plan.create": "Создание тарифа", "plan.update": "Изменение тарифа",
  "plan.schedule": "Планирование публикации", "plan.cancel_schedule": "Отмена запланированной публикации",
  "plan.retire": "Снятие предложений тарифа", "plan.retire_offer": "Снятие предложения",
  "admin.login.failed": "Неудачный вход", "admin.logout": "Выход из админ-панели",
  "admin.login.recovery_code": "Использование резервного кода", "admin.step_up.denied": "Подтверждение отклонено",
  "admin.2fa.failed": "Проверка второго фактора не пройдена", "admin.2fa.enrolled": "Подключение 2FA",
  "staff.archive": "Архивирование сотрудника",
  "staff.unarchive": "Возврат сотрудника из архива",
  "staff.restore": "Восстановление сотрудника",
  "staff.invite.revoke": "Отзыв приглашения",
  "staff.self.password.change": "Смена своего пароля",
  "staff.passkey.revoke": "Отзыв ключа сотрудника",
  "staff.passkeys.revoke": "Отзыв всех ключей сотрудника",
  "staff.totp.cancel": "Отмена заявки на сброс TOTP",
  "staff.create": "Создание сотрудника", "staff.profile": "Изменение профиля сотрудника",
  "staff.role": "Изменение роли сотрудника", "staff.status": "Изменение статуса сотрудника",
  "staff.invite": "Приглашение сотрудника", "staff.invite.accept": "Принятие приглашения",
  "staff.password.changed": "Смена пароля сотрудника", "staff.password.reset": "Назначение временного пароля",
  "staff.sessions.revoke_others": "Завершение остальных сеансов", "staff.session.owner_revoke": "Отзыв собственного сеанса",
  "staff.sessions.revoke": "Завершение сеансов сотрудника", "staff.session.revoke": "Отзыв сеанса сотрудника",
  "subscription.initial": "Первичная бесплатная выдача подписки",
  "user.create": "Создание заявки на регистрацию", "user.activate": "Активация аккаунта",
  "user.registration.activate": "Подтверждение регистрации", "user.registration.cancel": "Отмена заявки на регистрацию",
  "user.password.set": "Установка пароля клиента", "user.account_status": "Изменение статуса аккаунта",
  "segment.create": "Создание сегмента", "segment.archive": "Архивация сегмента", "audience.preview": "Предварительная проверка аудитории", "audience.apply": "Выполнение массовой операции", "audience.export": "Экспорт списка получателей",
  "settings.commercial_creation": "Изменение правил коммерческой выдачи",
  "settings.legacy_adoption": "Изменение правил принятия профилей",
  "settings.account_policy": "Активация и разрешения",
  "user.identity_limits": "Ограничения клиента",
  "user.contact_review": "Рассмотрение синхронизации контакта",
  "settings.registration_activation": "Изменение правил ручной активации",
  "settings.registration": "Изменение правил регистрации", "settings.update": "Изменение настроек", "payment.case_review": "Запись результата проверки платежа",
  "user.password.send_reset": "Запрос восстановления пароля",
  "user.hold": "Приостановка доступа",
  "user.release_hold": "Снятие ограничения доступа",
  "job.requeue": "Запрос повторной выдачи",
  "job.managed_create": "Разрешение создать профиль по результатам поиска",
  "user.reconcile_access": "Запрос сверки доступа",
  "user.binding_review": "Проверка привязки профиля",
  "order.reconcile": "Запрос сверки заказа",
  "refund.request": "Запрос возврата",
  "refund.approve": "Одобрение возврата",
  "subscription.compensate": "Начисление компенсации",
  "user.notice.send": "Отправка сервисного сообщения",
  "user.session.revoke": "Завершение сеанса клиента",
  "user.passkey.revoke": "Отзыв ключа клиента",
  "user.passkeys.revoke": "Отзыв всех ключей клиента",
  "user.sessions.revoke": "Завершение сеансов клиента",
  "user.subscription_link_policy": "Изменение политики ссылки клиента",
  "settings.subscription_link_policy": "Изменение общей политики ссылок",
  "user.panel_access.request": "Запрос операции подключения",
  "user.panel_access.recheck": "Повторная проверка подключения",
  "user.panel_access.reset_budget": "Сброс лимита операций подключения",
  "inventory.start": "Запуск сверки профилей",
  "inventory.cancel": "Остановка сверки профилей",
  "inventory.adopt_candidate": "Запрос принятия профиля",
  "inventory.reject_candidate": "Отклонение совпадения профиля",
  "inventory.reopen_candidate": "Пересмотр отклонённого совпадения",
  "inventory.apply_candidates": "Запрос применения совпадений",
  "inventory.cancel_adoption": "Остановка принятия профилей",
};

/** Action labels describe the recorded action, never imply success. Unknown codes remain available in detail. */
export function auditEventPresentation(value: unknown): { label: string; symbol: StatusSymbol } {
  if (typeof value !== "string" || !Object.hasOwn(auditActionNames, value)) return { label: "Другое действие", symbol: "unknown" };
  const label = auditActionNames[value]!;
  const symbol: StatusSymbol = value === "support.reply" ? "message" :
    value.startsWith("support.") ? "folder" :
    value.includes("password") || value.includes("2fa") || value.includes("recovery_code") ? "key" :
    value.startsWith("admin.") || value.includes("session") ? "shield" :
    value.startsWith("refund.") ? "refund" :
    value.startsWith("payment.") || value.startsWith("order.") ? "wallet" :
    value.startsWith("inventory.") || value.includes("reconcile") || value.includes("binding_review") ? "search" :
    value.includes("subscription_link") || value.includes("panel_access") ? "link" :
    value.startsWith("subscription.") ? "calendar" :
    value.startsWith("plan.") ? "layers" :
    value.includes("notice") ? "mail" :
    value.startsWith("staff.") || value.startsWith("user.") ? "user" :
    value.startsWith("settings.") ? "settings" :
    value.startsWith("segment.") || value.startsWith("audience.") ? "layers" :
    value.startsWith("job.") ? "refresh" : "unknown";
  return { label, symbol };
}
