/** Exact integer presentation; never parse an unsafe floating-point integer. */
export type IntegerValue = string | number | bigint;

export function parseDisplayInteger(value: IntegerValue | null | undefined): bigint | null {
  if (typeof value === "bigint") return value;
  if (typeof value === "number") return Number.isSafeInteger(value) ? BigInt(value) : null;
  if (typeof value === "string" && /^-?\d+$/.test(value)) return BigInt(value);
  return null;
}

export function formatInteger(value: IntegerValue | null | undefined): string | null {
  const integer = parseDisplayInteger(value);
  return integer === null ? null : new Intl.NumberFormat("ru-RU").format(integer);
}
