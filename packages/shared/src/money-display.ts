import { CURRENCIES, type Currency } from "./constants";

function currencyDigits(currency: string): 0 | 2 | null {
  return CURRENCIES.includes(currency as Currency) ? (currency === "XTR" ? 0 : 2) : null;
}

/** Presentation only. Minor units are never rounded or converted through a floating-point major amount. */
export function formatMinorAmount(value: string | number | bigint, currency: string,
  currencyDisplay: "code" | "symbol" = "code"): string | null {
  const digits = currencyDigits(currency);
  if (digits === null) return null;
  if (typeof value === "number" && !Number.isSafeInteger(value)) return null;
  if (typeof value === "string" && !/^-?\d+$/.test(value)) return null;
  const minor = BigInt(value);
  const formatter = new Intl.NumberFormat("ru-RU", {
    style: "currency", currency, currencyDisplay, minimumFractionDigits: digits, maximumFractionDigits: digits,
  });
  if (digits === 0) return formatter.format(minor);
  const whole = minor / 100n;
  const fraction = (minor < 0n ? -minor : minor) % 100n;
  // Preserve the minus sign for negative amounts smaller than one major unit.
  return formatter.formatToParts(minor < 0n && whole === 0n ? -1n : whole).map(part =>
    part.type === "fraction" ? String(fraction).padStart(2, "0") :
      part.type === "integer" && whole === 0n ? "0" : part.value).join("");
}

/** Editable, ungrouped major units. No currency suffix; never guess unsupported currency or round. */
export function formatMajorAmountInput(value: unknown, currency: string): string | null {
  const digits = currencyDigits(currency);
  if (digits === null || (typeof value !== "number" && typeof value !== "string" && typeof value !== "bigint")) return null;
  if (typeof value === "number" && !Number.isSafeInteger(value)) return null;
  const raw = String(value);
  if (!/^\d+$/.test(raw)) return null;
  const minor = BigInt(raw);
  if (minor > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  if (digits === 0) return String(minor);
  const fraction = minor % 100n;
  return String(minor / 100n) + (fraction ? "," + String(fraction).padStart(2, "0") : "");
}

/** Input parsing only. Business-specific positivity and maximum bounds belong to the caller. */
export function parseMajorAmountInput(value: string, currency: string): number | null {
  const digits = currencyDigits(currency);
  if (digits === null) return null;
  // Accept a decimal comma or point, not grouped, exponential or ambiguous input.
  const match = /^(\d{1,16})(?:[.,](\d{1,2}))?$/.exec(value.trim());
  if (!match || (digits === 0 && match[2])) return null;
  const whole = match[1];
  if (whole === undefined) return null;
  const minor = digits === 0 ? BigInt(whole) : BigInt(whole) * 100n + BigInt((match[2] ?? "").padEnd(2, "0"));
  return minor <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(minor) : null;
}
