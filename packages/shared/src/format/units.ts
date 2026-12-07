import { formatInteger, parseDisplayInteger, type IntegerValue } from "./number";

export type ByteSystem = "decimal" | "binary";
const labels = {
  decimal: ["Б", "кБ", "МБ", "ГБ", "ТБ", "ПБ", "ЭБ"],
  binary: ["Б", "КиБ", "МиБ", "ГиБ", "ТиБ", "ПиБ", "ЭиБ"],
} as const;

/** Rounded display only, using integer arithmetic even above MAX_SAFE_INTEGER.
 * System is required; missing, invalid and negative values are not unlimited. */
export function formatBytes(value: IntegerValue | null | undefined, system: ByteSystem, precision: 0 | 1 | 2 = 2): string | null {
  const bytes = parseDisplayInteger(value);
  if (bytes === null || bytes < 0n) return null;
  const base = system === "decimal" ? 1000n : 1024n;
  const units = labels[system];
  let unit = 0, divisor = 1n;
  while (unit < units.length - 1 && bytes >= divisor * base) {
    unit++;
    divisor *= base;
  }
  const scale = 10n ** BigInt(precision);
  const rounded = () => (bytes * scale * 2n + divisor) / (2n * divisor);
  let scaled = rounded();
  // Promote a rounded boundary (e.g. 1000 kB) to the next unit.
  if (unit < units.length - 1 && scaled >= base * scale) {
    unit++;
    divisor *= base;
    scaled = rounded();
  }
  const fraction = (scaled % scale).toString().padStart(precision, "0").replace(/0+$/, "");
  const text = formatInteger(scaled / scale) + (fraction ? "," + fraction : "");
  return text + "\u00a0" + units[unit];
}

/** Exact byte count for detail/audit; no rounded unit conversion. */
export function formatByteCount(value: IntegerValue | null | undefined): string | null {
  const bytes = parseDisplayInteger(value);
  return bytes === null || bytes < 0n ? null : formatInteger(bytes) + "\u00a0Б";
}
