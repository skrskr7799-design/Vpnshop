import { formatCount } from "@vpn/shared/format/language";
import { lookupStatus } from "@vpn/ui/status/core";
import { supportStatus } from "@vpn/ui/status/registry/support";
/** Device limits after "до" use the genitive; standalone counts use Russian plural rules. */
export function deviceCountText(count: number, afterLimit = true): string {
  return formatCount(count, "device", afterLimit ? "after-limit" : "standalone") ?? "—";
}

export function supportCaption(status: string): string {
  return lookupStatus(supportStatus, status).label;
}
