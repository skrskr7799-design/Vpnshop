import { formatMinorAmount } from "@vpn/shared/money-display";
import { formatInteger, parseDisplayInteger } from "@vpn/shared/format/number";

type RecordData = Record<string, unknown>;
export type ImpactState = "changed" | "unchanged" | "unknown";
const integer = (value: unknown): bigint | undefined =>
  typeof value === "number" || typeof value === "string" ? parseDisplayInteger(value) ?? undefined : undefined;
const known = (data: RecordData, key: string) => Object.hasOwn(data,key) && data[key] !== undefined;
const scalar = (value: unknown) => value === null || typeof value === "string" || typeof value === "boolean" ||
  (typeof value === "number" && Number.isFinite(value));

/** Only explicitly comparable fields get a numeric delta. No floating-point major amounts. */
export function compareImpact(prior: RecordData, next: RecordData, key: string): { state: ImpactState; delta?: string } {
  if (!known(prior,key) || !known(next,key)) return { state:"unknown" };
  const a=prior[key], b=next[key];
  const money = key === "amountMinor" || key === "amount";
  if (money || key === "deviceLimit" || key === "durationMonths") {
    const left=integer(a), right=integer(b);
    if (left === undefined || right === undefined) return {state:"unknown"};
    if (money && (typeof prior.currency !== "string" || prior.currency !== next.currency ||
        formatMinorAmount(left,prior.currency) === null)) return {state:"unknown"};
    const difference=right-left;
    if (difference === 0n) return {state:"unchanged"};
    const formatted=money ? formatMinorAmount(difference,String(prior.currency)) : formatInteger(difference);
    return {state:"changed", ...(formatted !== null && {delta:(difference>0n?"+":"")+formatted})};
  }
  if (!scalar(a) || !scalar(b)) return {state:"unknown"};
  return {state:Object.is(a,b)?"unchanged":"changed"};
}
export function impactValueKind(data: RecordData, key: string): "missing" | "null" | "value" {
  return !known(data,key) ? "missing" : data[key] === null ? "null" : "value";
}
/** Use only explicitly supplied monetary facts; absence is never zero. */
export function financialPreviewAmount(value: unknown, currency: unknown): string | null {
  const amount=integer(value);
  return amount !== undefined && amount >= 0n && typeof currency === "string" ? formatMinorAmount(amount,currency) : null;
}
