/** Device limits after "до" use the genitive; standalone counts use Russian plural rules. */
export function deviceCountText(count: number, afterLimit = true): string {
  const singular = count % 10 === 1 && count % 100 !== 11;
  if (afterLimit) return count + (singular ? " устройства" : " устройств");
  const few = count % 10 >= 2 && count % 10 <= 4 && (count % 100 < 12 || count % 100 > 14);
  return count + (singular ? " устройство" : few ? " устройства" : " устройств");
}

const supportCaptions: Record<string, string> = { OPEN: "Ожидает ответа поддержки", WAITING_CUSTOMER: "Ждём вашего ответа", IN_PROGRESS: "В работе", RESOLVED: "Решено", CLOSED: "Закрыто" };
export function supportCaption(status: string): string {
  return Object.hasOwn(supportCaptions, status) ? supportCaptions[status]! : "Состояние уточняется";
}
