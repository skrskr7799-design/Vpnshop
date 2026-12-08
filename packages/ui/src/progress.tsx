import type { ReactNode } from "react";

/** Counts are determinate only for valid, nonnegative, safe integer data and a positive total. */
export function processingFraction(value: number | null, total: number | null): number | null {
  return value !== null && total !== null && Number.isSafeInteger(value) && Number.isSafeInteger(total) && value >= 0 && total > 0 && value <= total
    ? value / total : null;
}

/** Shared progress presentation; the caller owns the domain state and its text.
 * Processing does not imply successful delivery or completion. */
export function ProcessingProgress({ label, value, total, summary, status }: {
  label: string; value: number | null; total: number | null; summary: ReactNode; status?: ReactNode;
}) {
  const fraction = processingFraction(value, total);
  const percent = fraction === null ? null : new Intl.NumberFormat("ru-RU", { style: "percent", maximumFractionDigits: 1 }).format(fraction);
  return <div className="mz-processing-progress">
    <div className="mz-processing-progress-header"><span>{label}</span>{status != null && <span>{status}</span>}</div>
    <div className="mz-processing-progress-values"><strong>{summary}</strong>{percent !== null && <span>{percent}</span>}</div>
    {fraction !== null && value !== null && total !== null && <progress aria-label={label} value={value} max={total}/>}
    {fraction === null && <span className="mz-processing-progress-unavailable">Доля обработки недоступна</span>}
  </div>;
}
