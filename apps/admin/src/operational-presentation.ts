/** UI projections only; server money and state contracts remain unchanged. */
import { CURRENCIES, type Currency } from "@vpn/shared";
export const offerCurrencies = CURRENCIES;
export type OfferCurrency = Currency;
// Preserve the existing 1–36 month contract; never silently replace an existing period.
export const offerDurations = Array.from({ length: 36 }, (_, index) => index + 1);
export function offerCurrency(value: unknown): OfferCurrency {
  return offerCurrencies.find(currency => currency === value) ?? "RUB";
}
export function offerDuration(value: unknown): number {
  return typeof value === "number" && offerDurations.includes(value) ? value : 1;
}
export function offerMajorInput(value: unknown, currency: OfferCurrency): string {
  const raw = typeof value === "number" || typeof value === "string" ? String(value) : "";
  if (!/^\d{1,9}$/.test(raw)) return "";
  const minor = Number(raw);
  if (!Number.isSafeInteger(minor) || minor > 100_000_000) return "";
  if (currency === "XTR") return String(minor);
  const fraction = minor % 100;
  return String(Math.floor(minor / 100)) + (fraction ? "," + String(fraction).padStart(2, "0") : "");
}
export function offerMinorInput(value: string, currency: OfferCurrency): number | null {
  const match = /^(\d{1,9})(?:[.,](\d{1,2}))?$/.exec(value.trim());
  if (!match || (currency === "XTR" && match[2])) return null;
  const amount = Number(match[1]) * (currency === "XTR" ? 1 : 100)
    + (currency === "XTR" ? 0 : Number((match[2] ?? "").padEnd(2, "0")));
  return Number.isSafeInteger(amount) && amount >= 1 && amount <= 100_000_000 ? amount : null;
}
export function currentOffers<T extends Record<string, unknown>>(rows: readonly T[]): T[] {
  return rows.filter(row => row.withdrawnAt === null);
}
export function publicationGroups<T extends Record<string, unknown>>(rows: readonly T[]) {
  return { pending: rows.filter(row => row.status === "SCHEDULED"), history: rows.filter(row => row.status !== "SCHEDULED") };
}
export function sessionGroups<T extends Record<string, unknown>>(rows: readonly T[]) {
  return {
    current: rows.filter(row => row.state === "ACTIVE" && row.current === true),
    active: rows.filter(row => row.state === "ACTIVE" && row.current !== true),
    history: rows.filter(row => row.state === "EXPIRED" || row.state === "REVOKED"),
    unknown: rows.filter(row => row.state !== "ACTIVE" && row.state !== "EXPIRED" && row.state !== "REVOKED"),
  };
}
