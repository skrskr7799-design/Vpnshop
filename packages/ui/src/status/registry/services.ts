import { statusEntry as entry, type StatusRegistry } from "../core";

export const observationState = {
  FRESH: entry("Актуально", "Наблюдение актуально; это не доказательство работы всех функций источника.", "success", "check"),
  STALE: entry("Устарело", "Последнее наблюдение устарело.", "attention", "clock"),
  UNAVAILABLE: entry("Недоступно", "Источник наблюдений недоступен.", "danger", "unplug"),
} as const satisfies StatusRegistry;

export const integrationConfig = {
  DISABLED: entry("Отключено", "Интеграция отключена.", "neutral", "power"),
  CONFIGURED_UNVERIFIED: entry("Не проверено", "Интеграция настроена, но рабочее состояние не подтверждено.", "attention", "settings"),
  CONTRACT_BLOCKED: { ...entry("Не допущено", "Контракт интеграции не подтверждён.", "danger", "shield"), shieldVariant: "alert" },
  OBLIGATIONS_WITHOUT_PROVIDER: entry("Есть обязательства", "Существуют незавершённые операции без доступного провайдера.", "attention", "alert"),
} as const satisfies StatusRegistry;

export const featureAvailability = {
  ENABLED: entry("Включено", "Функция включена в настройках.", "success", "power"),
  DISABLED: entry("Отключено", "Функция отключена в настройках.", "neutral", "power"),
  MAINTENANCE: entry("Обслуживание", "Включён режим технического обслуживания.", "attention", "settings"),
} as const satisfies StatusRegistry;

export const metricAttention = {
  ATTENTION: entry("Требует внимания", "Актуальный показатель превышает порог внимания.", "attention", "alert"),
  INTERVENTION: entry("Нужно вмешательство", "Актуальный показатель требует вмешательства оператора.", "danger", "alert"),
} as const satisfies StatusRegistry;
