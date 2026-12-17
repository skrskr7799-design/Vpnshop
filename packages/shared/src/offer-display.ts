import { formatMinorAmount } from "./money-display";
import { formatDuration } from "./format/duration";
import { formatCount } from "./format/language";

/** Catalog presentation only. Null denotes an incomplete draft field.
 * Callers own domain validation, availability and publication. */
export function offerDisplay({ name, amountMinor, currency, durationMonths, deviceLimit }: {
  name: string | null; amountMinor: string | number | null; currency: string;
  durationMonths: number | null; deviceLimit: number | null;
}) {
  return {
    name: name ?? "—",
    price: amountMinor === null ? "—" : formatMinorAmount(amountMinor, currency, "symbol") ?? `${amountMinor} ${currency} (мин. ед.)`,
    terms: (formatDuration(durationMonths, "month", "compact") ?? "—") + " · до " + (formatCount(deviceLimit, "device", "after-limit") ?? "—"),
  };
}
