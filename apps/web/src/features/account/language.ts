import { formatCount } from "@vpn/shared/format/language";
import { lookupStatus } from "@vpn/ui/status/core";
import { supportStatus } from "@vpn/ui/status/registry/support";
/** Device limits after "до" use the genitive; standalone counts use Russian plural rules. */
export function deviceCountText(count: number | null, afterLimit = true): string {
  if (count === null) return "Лимит не указан";
  if (count === 0) return "Без ограничения";
  return formatCount(count, "device", afterLimit ? "after-limit" : "standalone") ?? "—";
}

export function supportCaption(status: string): string {
  return lookupStatus(supportStatus, status).label;
}

export function registrationLabel(count: number | undefined, limit: number | null) {
  if (count === undefined) return limit === null ? "Лимит устройств не указан" : "Лимит устройств: " + (limit || deviceCountText(limit));
  return "Зарегистрировано устройств: " + count + (limit === null ? "" : limit === 0 ? " · Без ограничений" : " из " + limit);
}

export function discoveryMessage(state: import("@vpn/shared").OwnerSubscription["discoveryState"]) {
  return state === "SEARCHING" ? "Проверяем наличие подписки…" : state === "ADOPTING" ? "Подготавливаем подписку…" :
    state === "WAITING_REVIEW" ? "Проверка подписки ожидает подтверждения." :
    state === "REVIEW" ? "Проверка подписки требует внимания. Обратитесь в поддержку." : null;
}
export function discoveryRefreshInterval(summary: import("@vpn/shared").OwnerSubscription | undefined) {
  return summary?.discoveryState === "SEARCHING" || summary?.discoveryState === "ADOPTING" ? 4000 : false;
}
