import { formatInteger, parseDisplayInteger, type IntegerValue } from "./number";

export type CountNoun = "device" | "subscription" | "message" | "payment" | "day" | "month" | "hour" | "minute" | "second";
export type CountRole = "standalone" | "after-limit";
type Forms = readonly [one: string, few: string, many: string, limitOne: string, limitMany: string];
const nouns: Record<CountNoun, Forms> = {
  device: ["устройство", "устройства", "устройств", "устройства", "устройств"],
  subscription: ["подписка", "подписки", "подписок", "подписки", "подписок"],
  message: ["сообщение", "сообщения", "сообщений", "сообщения", "сообщений"],
  payment: ["платёж", "платежа", "платежей", "платежа", "платежей"],
  day: ["день", "дня", "дней", "дня", "дней"],
  month: ["месяц", "месяца", "месяцев", "месяца", "месяцев"],
  hour: ["час", "часа", "часов", "часа", "часов"],
  minute: ["минута", "минуты", "минут", "минуты", "минут"],
  second: ["секунда", "секунды", "секунд", "секунды", "секунд"],
};

/** The after-limit form is used after an explicit "до", not as a generic plural. */
export function formatCount(value: IntegerValue | null | undefined, noun: CountNoun, role: CountRole = "standalone"): string | null {
  const count = parseDisplayInteger(value);
  if (count === null || count < 0n) return null;
  const last = count % 10n, lastTwo = count % 100n;
  const one = last === 1n && lastTwo !== 11n;
  const few = last >= 2n && last <= 4n && !(lastTwo >= 12n && lastTwo <= 14n);
  const forms = nouns[noun];
  return formatInteger(count) + "\u00a0" + forms[role === "after-limit" ? (one ? 3 : 4) : one ? 0 : few ? 1 : 2];
}
