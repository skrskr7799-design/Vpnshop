import { CURRENCIES, type Currency } from "./constants";

/** Presentation only. Minor units are never rounded or converted through a floating-point major amount. */
export function formatMinorAmount(value: string | number | bigint, currency: string,
  currencyDisplay: "code" | "symbol" = "code"): string | null {
  if (!CURRENCIES.includes(currency as Currency)) return null;
  if (typeof value === "number" && !Number.isSafeInteger(value)) return null;
  if (typeof value === "string" && !/^-?\d+$/.test(value)) return null;
  const minor = BigInt(value);
  const digits = currency === "XTR" ? 0 : 2;
  const formatter = new Intl.NumberFormat("ru-RU", {
    style: "currency", currency, currencyDisplay, minimumFractionDigits: digits, maximumFractionDigits: digits,
  });
  if (currency === "XTR") return formatter.format(minor);
  const whole = minor / 100n;
  const fraction = (minor < 0n ? -minor : minor) % 100n;
  // Preserve the minus sign for negative amounts smaller than one major unit.
  return formatter.formatToParts(minor < 0n && whole === 0n ? -1n : whole).map(part =>
    part.type === "fraction" ? String(fraction).padStart(2, "0") :
      part.type === "integer" && whole === 0n ? "0" : part.value).join("");
}
