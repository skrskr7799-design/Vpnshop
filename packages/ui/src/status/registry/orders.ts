import { statusEntry as entry, type StatusRegistry } from "../core";

export const orderStatus = {
  PENDING: entry("Ждёт оплаты", "Заказ ожидает оплаты.", "waiting", "clock"),
  PAID: entry("Оплачен", "Заказ оплачен; выдача подписки ещё не завершена.", "success", "wallet"),
  FULFILLED: entry("Выдан", "Подписка по заказу выдана или продлена.", "success", "check"),
  EXPIRED: entry("Истёк", "Окно оплаты заказа истекло.", "neutral", "hourglass"),
  CANCELED: entry("Отменён", "Заказ отменён.", "neutral", "cancel"),
  REFUNDED: entry("Возвращён", "По заказу подтверждён возврат.", "waiting", "refund"),
} as const satisfies StatusRegistry;

export const orderState = {
  OPEN: entry("Открыт", "Заказ открыт для обработки.", "waiting", "folder"),
  ALLOCATED: entry("Зачтён", "Оплата зачтена в заказе.", "success", "check"),
  EXPIRED: entry("Истёк", "Окно оформления заказа истекло.", "neutral", "hourglass"),
  CANCELED: entry("Отменён", "Заказ отменён.", "neutral", "cancel"),
  LEGACY: entry("Архив", "Историческая запись; современные гарантии оформления не подтверждены.", "neutral", "archive"),
} as const satisfies StatusRegistry;
