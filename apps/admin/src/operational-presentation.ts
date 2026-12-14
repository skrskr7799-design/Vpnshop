/** UI projections only; server money and state contracts remain unchanged. */
import { CURRENCIES, type Currency, formatMajorAmountInput, parseMajorAmountInput, upsertPriceSchema } from "@vpn/shared";
export const offerCurrencies = CURRENCIES;
export type OfferCurrency = Currency;
// The publication commands use offerTerms (1/3/6), not the legacy upsertPriceSchema duration range.
// Keep this presentation list aligned with the publication API until a shared publication schema is provided.
export const offerDurations: readonly number[] = [1, 3, 6];
export function offerCurrency(value: unknown): OfferCurrency {
  return offerCurrencies.find(currency => currency === value) ?? "RUB";
}
export function offerDuration(value: unknown): number {
  return typeof value === "number" && offerDurations.includes(value) ? value : 1;
}
export function offerMajorInput(value: unknown, currency: OfferCurrency): string {
  return formatMajorAmountInput(value, currency) ?? "";
}
export function offerMinorInput(value: string, currency: OfferCurrency): number | null {
  const minor = parseMajorAmountInput(value, currency);
  // The existing publication amount bounds match the shared price schema.
  return upsertPriceSchema.shape.amount.safeParse(minor).success ? minor : null;
}
export function currentOffers<T extends Record<string, unknown>>(rows: readonly T[]): T[] {
  return rows.filter(row => row.withdrawnAt === null);
}
// Match the immutable published terms, never the editable plan or a page of history.
export function publicationComparison(offers: readonly Record<string, unknown>[], draft: Record<string, unknown>) {
  const matches = offers.filter(row => row.withdrawnAt === null &&
    row.durationMonths === draft.durationMonths && row.currency === draft.currency);
  const row = matches.length === 1 ? matches[0] : undefined;
  if (!row || typeof row.name !== "string" || !Number.isInteger(row.amount) || !Number.isInteger(row.deviceLimit))
    return undefined;
  const prior = { name: row.name, durationMonths: row.durationMonths, currency: row.currency,
    amountMinor: row.amount, deviceLimit: row.deviceLimit };
  return { prior, unchanged: row.priceActive === true && row.catalogAvailable === true &&
    Object.entries(prior).every(([key, value]) => value === draft[key]) };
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
