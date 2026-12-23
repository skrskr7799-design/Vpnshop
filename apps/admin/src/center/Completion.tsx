import { useState } from "react";
import { Button } from "@vpn/ui";
import { K, O, V, S, Slider, type Values } from "./Figures";
import { formatEpoch, show, states, type Reading, type Series, type Snapshot } from "./data";
import { useStudyMotion } from "./study-motion";
import { braidPath, pleat, updateFeed, type FeedKind, type FeedState } from "./completion-model";

export function TimePleat({ series }: { series: Series }) {
  const motion = useStudyMotion();
  if (series.step !== 300 || !series.points.length) return null;
  const { marks, slots, zeros, missing } = pleat(series.points, motion.fraction);
  return (
    <section className="oc-study oc-pleat">
      <h3>Плиссе времени</h3>
      <svg viewBox="0 0 300 150" role="img" aria-label="Сжатие измеренных нулевых интервалов"
        {...motion.pointer} data-fraction={motion.fraction.toFixed(3)}>
        {marks.map(({ x, value, height }, i) => (
          <line key={i} x1={x} x2={x} y1={75 - height} y2={75 + height}
            stroke={value === null ? S : value === 0 ? S : i % 3 === 0 ? O : K}
            strokeWidth={value === 0 ? 1 : 2.4} strokeLinecap="round"
            strokeDasharray={value === null ? "3 5" : undefined} />
        ))}
      </svg>
      <Slider name="Сжать паузы" max={100} value={motion.targetPercent} set={motion.set} />
      <p>{slots * 5} мин · нулевые окна {zeros} · пропуски {missing}</p>
      <small>Каждая черта — пять минут. Сжимаются только измеренные нули, не время наблюдения. Пунктир — нет замера.</small>
    </section>
  );
}

const lanes = [
  ["jobs_ready", "Выдача", K],
  ["access_due", "Доступ", O],
  ["adoption_due", "Принятие", V],
] as const;
export function TaskBraid({ values }: { values: Values }) {
  const motion = useStudyMotion();
  return (
    <article className="oc-braid">
      <h2>Переплёт задач</h2>
      <svg viewBox="0 0 300 150" role="img" aria-label="Три независимые очереди, переплетённое или раздельное представление"
        {...motion.pointer} data-fraction={motion.fraction.toFixed(3)}>
        {lanes.map(([id, , color], lane) => {
          const r = values[id];
          const known = r?.status === "available" && r.value !== null;
          return <polyline key={id} points={braidPath(lane, motion.fraction)} fill="none"
            stroke={known ? color : S} strokeWidth="7" strokeLinecap="round" strokeLinejoin="round"
            strokeDasharray={known ? undefined : "2 10"} opacity={known && r.value === 0 ? 0.35 : 1} />;
        })}
      </svg>
      <Slider name="Расплести очереди" max={100} value={motion.targetPercent} set={motion.set} />
      <ul className="oc-lanes">
        {lanes.map(([id, label, color]) => (
          <li key={id}>
            <svg viewBox="0 0 18 10" aria-hidden="true"><line x1="3" x2="15" y1="5" y2="5" stroke={color} strokeWidth="5" strokeLinecap="round" /></svg>
            <span>{label}</span>
            <b>{values[id]?.status === "available" ? show(values[id]?.value) : states[values[id]?.status ?? "unknown"]}</b>
          </li>
        ))}
      </ul>
      <small>Независимые агрегаты текущего снимка. Пересечения — визуальный приём, не зависимости или переходы задач.</small>
    </article>
  );
}

const filters: [FeedKind | "all", string][] = [["all", "Все"], ["payments", "Платежи"], ["fault", "Сбои"], ["queue", "Очереди"]];
function readingText(reading: Reading | undefined) {
  return !reading ? "—" : reading.status === "available" ? show(reading.value) : states[reading.status];
}
export function LiveFeed({ snapshot }: { snapshot: Snapshot }) {
  const [feed, setFeed] = useState<FeedState>(() => updateFeed(undefined, snapshot));
  const [filter, setFilter] = useState<FeedKind | "all">("all");
  const [frozen, freeze] = useState<FeedState | null>(null);
  const [hovered, hover] = useState<FeedState | null>(null);
  // Render-phase adjustment is bounded by the monotonic snapshot timestamp;
  // no timer, network observer, persistence or synthetic events.
  const next = updateFeed(feed, snapshot);
  if (next !== feed) setFeed(next);
  const current = frozen ?? hovered ?? next;
  const rows = current.items.filter((item) => filter === "all" || item.kind === filter).slice(0, 6);
  return (
    <article className="fd" onPointerEnter={() => hover(next)} onPointerLeave={() => hover(null)}>
      <div className="fdh">
        <h2>Живая лента событий</h2>
        <Button aria-pressed={frozen !== null} onClick={() => freeze(frozen ? null : next)}>
          {frozen ? "Продолжить" : "Пауза"}
        </Button>
      </div>
      <div className="oc-tools" aria-label="Фильтр событий">
        {filters.map(([id, label]) => (
          <Button key={id} aria-pressed={filter === id} onClick={() => setFilter(id)}>{label}</Button>
        ))}
      </div>
      <ul className="fdl">
        {rows.map((item) => (
          <li key={item.key} className={item.kind}>
            <i aria-hidden="true" />
            <span>{item.label}<small>{readingText(item.before)} → {readingText(item.reading)}</small></span>
            <small title={formatEpoch(item.at)}>{formatEpoch(item.at, "clock-seconds")}</small>
          </li>
        ))}
      </ul>
      {rows.length === 0 && <p>Нет зафиксированных изменений в этой категории.</p>}
      <small>Изменения агрегатов с открытия центра · время снимка, не время операции. {frozen || hovered ? "Просмотр приостановлен." : "Обновляется со снимком."}</small>
    </article>
  );
}
