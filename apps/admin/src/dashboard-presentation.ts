/** Render a cohort ratio only when both counts are meaningful and consistent. */
export function conversionFraction(registered: unknown, paid: unknown): number | null {
  if (typeof registered !== "number" || typeof paid !== "number" ||
      !Number.isSafeInteger(registered) || !Number.isSafeInteger(paid) ||
      registered <= 0 || paid < 0 || paid > registered) return null;
  return paid / registered;
}
