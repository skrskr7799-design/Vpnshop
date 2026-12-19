import { formatCount } from "@vpn/shared/format/language";
import { lookupStatus } from "@vpn/ui/status/core";
import { supportStatus } from "@vpn/ui/status/registry/support";
/** Device limits after "до" use the genitive; standalone counts use Russian plural rules. */
export function deviceCountText(count: number | null, afterLimit = true): string {
  if (count === null) return "По настройкам панели";
  if (count === 0) return "Без ограничения";
  return formatCount(count, "device", afterLimit ? "after-limit" : "standalone") ?? "—";
}

export function supportCaption(status: string): string {
  return lookupStatus(supportStatus, status).label;
}
