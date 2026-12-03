/** Keep the exact backend seconds; the human duration is supplemental only. */
export function describeWarningSeconds(value: unknown): string {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 30 || value > 86400) return "Нет данных";
  const hours = Math.floor(value / 3600), minutes = Math.floor(value % 3600 / 60), seconds = value % 60;
  const parts = [hours ? hours + " ч" : "", minutes ? minutes + " мин" : "", seconds ? seconds + " с" : ""].filter(Boolean);
  return parts.join(" ") + " · " + value.toLocaleString("ru-RU") + " сек";
}
