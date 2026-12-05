import { statusEntry as entry, type StatusRegistry } from "../core";

export const audienceResult = {
  REVOKED: entry("Сеансы завершены", "Сеансы получателя завершены.", "success", "lock"),
  COMPENSATED: entry("Начислено", "Дни компенсации начислены.", "success", "check"),
  ALREADY_COMPENSATED: entry("Уже начислено", "Компенсация за этот инцидент уже начислялась.", "neutral", "check"),
  INELIGIBLE: entry("Не подходит", "Нет подходящего оплаченного периода; получатель пропущен.", "neutral", "minus"),
} as const satisfies StatusRegistry;
