import { statusEntry as entry, type StatusRegistry } from "../core";

export const offerPublication = {
  SCHEDULED: entry("Запланирован", "Публикация предложения запланирована.", "waiting", "calendar"),
  PUBLISHED: entry("Опубликован", "Предложение опубликовано.", "success", "check"),
  CANCELED: entry("Отменён", "Публикация отменена.", "neutral", "cancel"),
  SUPERSEDED: entry("Заменён", "Публикация заменена другой ревизией.", "neutral", "layers"),
} as const satisfies StatusRegistry;

export const offerSale = {
  ACTIVE: entry("В продаже", "Предложение доступно для продажи.", "success", "check"),
  INACTIVE: entry("Не в продаже", "Предложение не выставлено на продажу.", "neutral", "archive"),
} as const satisfies StatusRegistry;
