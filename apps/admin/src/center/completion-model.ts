import type { Reading, Snapshot } from "./data";

export const feedMetrics = [
  ["payment_backlog", "payments", "Платежи в обработке"],
  ["unallocated_captures", "payments", "Платежи без распределения"],
  ["jobs_ready", "queue", "Готовые задачи"],
  ["jobs_review", "queue", "Ручная проверка задач"],
  ["mail_available", "queue", "Доступные письма"],
  ["jobs_abandoned", "fault", "Оставленные задачи"],
  ["mail_exhausted", "fault", "Исчерпаны повторы SMTP"],
  ["up_public-api", "fault", "Сбор Public API"],
  ["up_admin-api", "fault", "Сбор Admin API"],
  ["up_worker", "fault", "Сбор Worker"],
  ["postgres_up", "fault", "PostgreSQL"],
] as const;
export type FeedKind = (typeof feedMetrics)[number][1];
export type FeedItem = {
  key: string;
  at: number;
  kind: FeedKind;
  label: string;
  before?: Reading;
  reading: Reading;
};
export type FeedState = { at: number; readings: Record<string, Reading>; items: FeedItem[] };

export function updateFeed(previous: FeedState | undefined, snapshot: Snapshot): FeedState {
  if (previous && snapshot.at <= previous.at) return previous;
  const readings: Record<string, Reading> = {};
  const additions: FeedItem[] = [];
  for (const [id, kind, label] of feedMetrics) {
    const reading = snapshot.values.find((r) => r.id === id);
    if (!reading) continue;
    readings[id] = reading;
    const before = previous?.readings[id];
    // Initial observation is a baseline, not an invented historical event.
    if (!previous || !before) continue;
    if (before.status === reading.status && before.value === reading.value) continue;
    additions.push({ key: snapshot.at + ":" + id, at: snapshot.at, kind, label, before, reading });
  }
  return { at: snapshot.at, readings, items: [...additions, ...(previous?.items ?? [])].slice(0, 24) };
}

// Each sample is a measured, disjoint five-minute increase. A null is never
// compressed or counted as silence. Geometry preserves the order of all slots.
export function pleat(points: (number | null)[], fraction: number) {
  const values = points.slice(-40);
  const u = Math.min(1, Math.max(0, fraction));
  const weights = values.map((v) => (v === 0 ? 1 - 0.85 * u : 1));
  const sum = weights.reduce((a, b) => a + b, 0) || 1;
  const peak = Math.max(1, ...values.map((v) => v ?? 0));
  let offset = 0;
  const marks = values.map((value, i) => {
    const width = weights[i]! / sum * 234;
    const x = 33 + offset + width / 2;
    offset += width;
    return { x, value, height: value === null ? 28 : 3 + 39 * Math.max(0, value) / peak };
  });
  return { marks, slots: values.length, zeros: values.filter((v) => v === 0).length,
    missing: values.filter((v) => v === null).length };
}

export function braidPath(lane: number, fraction: number) {
  const u = Math.min(1, Math.max(0, fraction));
  return Array.from({ length: 92 }, (_, i) => {
    const t = i / 91;
    const y = 75 + (1 - u) * 32 * Math.sin(t * Math.PI * 4 + lane * Math.PI * 2 / 3) + u * (lane - 1) * 38;
    return (32 + 236 * t).toFixed(2) + "," + y.toFixed(2);
  }).join(" ");
}
