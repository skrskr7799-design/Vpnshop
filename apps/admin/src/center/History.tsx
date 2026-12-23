import { Fragment, useState, useEffect, useLayoutEffect, useRef } from "react";
import { Button } from "@vpn/ui";
import { runMotionFrames } from "@vpn/ui/motion/policy";
import { Slider, C, V, O, G, S } from "./Figures";
import { show, states, title, useRead, type Definition, type Series } from "./data";
import { TimePleat } from "./Completion";

type Samples = (number | null)[];
const time = (seconds: number) => show(seconds, "epoch");
function domain(a: Samples) {
  const data = a.filter((v) => v != null);
  const lo = Math.min(...data),
    hi = Math.max(...data);
  return (v: number) => (hi === lo ? 0.5 : (v - lo) / (hi - lo));
}
export function Trace({
  a,
  w,
  h,
  pad = 0,
  fill = false,
  extent,
}: {
  a: Samples;
  w: number;
  h: number;
  pad?: number;
  fill?: boolean;
  extent?: Samples;
}) {
  const scale = domain(extent ?? a);
  const groups: string[][] = [];
  a.forEach((v, i) => {
    if (v == null) return;
    if (a[i - 1] == null) groups.push([]);
    groups.at(-1)!.push([(i * w) / Math.max(1, a.length - 1), h - pad - scale(v) * (h - pad * 2)].join(","));
  });
  return (
    <>
      {groups.map((points, i) => (
        <Fragment key={i}>
          {fill && (
            <polygon
              fill={V}
              opacity=".12"
              points={
                points[0]!.split(",")[0] +
                "," +
                h +
                " " +
                points.join(" ") +
                " " +
                points.at(-1)!.split(",")[0] +
                "," +
                h
              }
            />
          )}
          {points.length === 1 ? (
            <circle cx={points[0]!.split(",")[0]} cy={points[0]!.split(",")[1]} r="2" fill={V} />
          ) : (
            <polyline
              className={fill ? "fl2" : undefined}
              points={points.join(" ")}
              pathLength="1"
              fill="none"
              stroke={V}
              strokeWidth={fill ? 2.5 : 2}
              strokeLinejoin="round"
            />
          )}
        </Fragment>
      ))}
    </>
  );
}
function Spring({ a, start, step, unit }: { a: Samples; start: number; step: number; unit: string }) {
  const target = useRef(0.3),
    head = useRef<HTMLElement>(null),
    cancelMotion = useRef<(() => void) | null>(null),
    pos = useRef(0.3),
    speed = useRef(0);
  const [fraction, set] = useState(0.3);
  const i = Math.round(fraction * (a.length - 1));
  function move(value: number) {
    target.current = Math.min(1, Math.max(0, value));
    set(target.current);
    if (cancelMotion.current) return;
    let last = performance.now() - 16;
    let settled = false;
    const cancel = runMotionFrames(t => {
      if (!head.current) return false;
      if (t - last >= 16) {
        last = t;
        speed.current = (speed.current + (target.current - pos.current) * 0.12) * 0.78;
        pos.current += speed.current;
        if (Math.abs(pos.current - target.current) + Math.abs(speed.current) < 0.0001) return false;
        head.current.style.left = pos.current * 100 + "%";
      }
      return true;
    }, () => {
      settled = true;
      cancelMotion.current = null;
      pos.current = target.current;
      speed.current = 0;
      if (head.current) head.current.style.left = pos.current * 100 + "%";
    });
    if (!settled) cancelMotion.current = cancel;
  }
  useEffect(() => () => {
    cancelMotion.current?.();
    cancelMotion.current = null;
  }, []);
  const text = time(start + i * step) + " · " + (a[i] == null ? "нет замера" : show(a[i], unit));
  return (
    <>
      <p>{text}</p>
      <div
        className="scr"
        role="slider"
        tabIndex={0}
        aria-label="Момент времени"
        aria-valuetext={text}
        aria-valuenow={i}
        aria-valuemin={0}
        aria-valuemax={a.length - 1}
        onKeyDown={(e) => {
          const value = (
            {
              Home: 0,
              End: 1,
              ArrowRight: (i + 1) / Math.max(1, a.length - 1),
              ArrowLeft: (i - 1) / Math.max(1, a.length - 1),
            } as Record<string, number>
          )[e.key];
          if (value != null) {
            e.preventDefault();
            move(value);
          }
        }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          move((e.clientX - e.currentTarget.getBoundingClientRect().left) / e.currentTarget.clientWidth);
        }}
        onPointerMove={(e) => {
          if (e.pointerType === "mouse" || e.currentTarget.hasPointerCapture(e.pointerId))
            move((e.clientX - e.currentTarget.getBoundingClientRect().left) / e.currentTarget.clientWidth);
        }}
      >
        <i ref={head} className="hd" style={{ left: "30%" }} />
      </div>
    </>
  );
}
function Morph({ a }: { a: Samples }) {
  const [j, set] = useState(40);
  const p = a.slice(-19),
    scale = domain([0, ...p]);
  return (
    <>
      <svg viewBox="0 0 336 158" onClick={() => set(j > 50 ? 0 : 100)}>
        {p.map((v, i) => {
          if (v == null) return null;
          const x = 36 + 16 * i,
            y = 133 - scale(v) * 119,
            last = p[i - 1];
          return (
            <g key={i}>
              <line
                x1={x}
                x2={x}
                y1="133"
                y2={y}
                stroke={C}
                strokeWidth={Math.max(0.01, 10 - j * 0.1)}
                opacity={1 - j / 100}
              />
              {last != null && (
                <line
                  x1={x - 16}
                  x2={x}
                  y1={133 - scale(last) * 119}
                  y2={y}
                  stroke={V}
                  strokeWidth="2"
                  opacity={j / 100}
                />
              )}
              <circle cx={x} cy={y} r="3" fill={V} />
            </g>
          );
        })}
      </svg>
      <Slider name="Точки в линию" max={100} value={j} set={set} />
    </>
  );
}
function Chart({ s, d }: { s: Series; d: Definition }) {
  const [u, set] = useState(0),
    [j, zoom] = useState(55),
    [mode, choose] = useState("Ряд");
  const [cursor, setCursor] = useState<number | null>(null);
  const { points: a, start, step } = s;
  const peak = a.indexOf(Math.max(...a.filter((v) => v != null)));
  const width = 101 - 0.85 * u;
  const l =
    mode === "Диапазон"
      ? Math.floor(((1 - width / 101) * a.length) / 2)
      : mode === "Всплеск"
        ? Math.max(0, peak - 5 - j)
        : 0;
  const r = mode === "Диапазон" ? a.length - l : mode === "Всплеск" ? Math.min(a.length, peak + 6 + j) : a.length;
  const segment = a.slice(l, r);
  const selected = cursor === null ? null : Math.min(segment.length - 1, cursor);
  const x = selected === null ? -9 : (300 * selected) / Math.max(1, segment.length - 1);
  return (
    <>
      <div className="oc-tools">
        {[
          "Ряд",
          "Диапазон",
          "Всплеск",
          ...(a.length >= 19 && !a.some((n) => n != null && n < 0) ? ["Переход"] : []),
        ].map((t) => (
          <Button key={t} aria-pressed={mode === t} onClick={() => choose(t)}>
            {t}
          </Button>
        ))}
      </div>
      {mode === "Переход" ? (
        <Morph a={a} />
      ) : (
        <>
          <svg
            className="ar2"
            viewBox="0 0 300 120"
            onPointerMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const fraction = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
              setCursor(Math.round(fraction * (segment.length - 1)));
            }}
            onPointerLeave={() => setCursor(null)}
            onClick={() => {
              if (mode === "Всплеск") zoom(j > 20 ? 0 : 55);
            }}
          >
            <Trace a={segment} extent={mode === "Всплеск" ? a : undefined} w={300} h={120} pad={15} fill />
            {selected !== null && <line x1={x} x2={x} y1="0" y2="120" stroke={S} pointerEvents="none" />}
          </svg>
          <small>
            {selected === null
              ? "Наведите на график или используйте шкалу времени"
              : time(start + (l + selected) * step) + " · " +
                (segment[selected] == null ? "нет замера" : show(segment[selected], d.unit))}
          </small>
          <div className="axh">
            <small>{time(start + l * step)}</small>
            <small>{time(start + (r - 1) * step)}</small>
          </div>
          {mode === "Всплеск" && <Slider name="Шагов вокруг пика" max={55} value={j} set={zoom} />}
          {mode === "Диапазон" && (
            <>
              <svg
                viewBox="0 0 300 150"
                onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
                onPointerMove={(e) => {
                  if (e.currentTarget.hasPointerCapture(e.pointerId))
                    set(
                      Math.max(
                        0,
                        Math.min(
                          100,
                          Math.round(
                            (101 -
                              Math.abs(
                                ((e.clientX - e.currentTarget.getBoundingClientRect().left) * 300) /
                                  e.currentTarget.clientWidth -
                                  150,
                              )) /
                              0.85,
                          ),
                        ),
                      ),
                    );
                }}
              >
                <rect x="26" y="57" width="248" height="36" rx="8" opacity=".13" fill={S} />
                <rect x={150 - width} y="57" width={width * 2} height="36" rx="5" fill={V} />
                {[150 - width, 150 + width].map((x, i) => (
                  <g key={i}>
                    <line x1={x} x2={x} y1="38" y2="112" stroke={O} strokeWidth="5" />
                    <circle cx={x} cy="39" r="9" fill={O} />
                  </g>
                ))}
              </svg>
              <Slider name="Прищепка диапазона" max={100} value={u} set={set} />
            </>
          )}
          <Spring a={segment} start={start + l * step} step={step} unit={d.unit} />
        </>
      )}
      <p>
        Шаг {step} с · пропусков {segment.filter((v) => v == null).length}
      </p>
      {d.id.startsWith("up_") && (
        <>
          <Freshness s={s} />
          <Gaps s={s} />
        </>
      )}
      {d.id.endsWith("_events") && (
        <>
          <TimePleat series={s} />
          <Density s={s} />
          <h3>Счётчик пакетов</h3>
          <small>Приращения за пять минут</small>
          <svg viewBox="0 0 336 158">
            {a
              .slice(-10)
              .map((v, i) =>
                v == null ? null : (
                  <rect
                    key={i}
                    x={32 + 29.6 * i}
                    y={133 - (v * 119) / Math.max(1, ...a.filter((x) => x != null))}
                    width="24"
                    height={(v * 119) / Math.max(1, ...a.filter((x) => x != null))}
                    fill={i === 9 ? G : C}
                  />
                ),
              )}
          </svg>
        </>
      )}
    </>
  );
}
export function History({
  d,
  period,
  setPeriod,
  periods,
}: {
  d: Definition;
  period: number;
  setPeriod: (n: number) => void;
  periods: number[];
}) {
  const p = periods.find((t) => t >= period && t >= 2 * d.seconds) ?? 86400;
  const q = useRead<Series>(
    "history?metric=" + encodeURIComponent(d.id) + "&period=" + p,
    Math.max(30000, d.seconds * 1000),
  );
  const tabs = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const root = tabs.current;
    if (!root) return;
    const sync = () => {
      const active = root.querySelector<HTMLButtonElement>('button[aria-pressed="true"]');
      if (!active) return;
      root.style.setProperty("--ink-x", active.offsetLeft + "px");
      root.style.setProperty("--ink-width", active.offsetWidth + "px");
    };
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(root);
    for (const button of root.querySelectorAll("button")) observer.observe(button);
    return () => observer.disconnect();
  }, [p, d.seconds]);
  return (
    <article tabIndex={-1} className="ch2">
      <h2>{title(d)}</h2>
      <div className="oc-period-tabs" ref={tabs}>
        {periods
          .filter((n) => n >= 2 * d.seconds)
          .map((t) => (
            <Button key={t} aria-pressed={p === t} onClick={() => setPeriod(t)}>
              {t === 900 ? "15 мин" : t / 3600 + " ч"}
            </Button>
          ))}
        <i className="oc-period-ink" aria-hidden="true" />
      </div>
      {!q.isError && q.data?.status === "available" ? (
        <Chart key={d.id + p} d={d} s={q.data} />
      ) : (
        <p>{states[q.isError ? "unavailable" : (q.data?.status ?? "loading")]}</p>
      )}
    </article>
  );
}

// Only disjoint, complete five-minute increases can be combined.
export function buckets(a: Samples, size: number): Samples {
  const tail = a.slice(a.length % size);
  return Array.from({ length: tail.length / size }, (_, i) => {
    const part = tail.slice(i * size, (i + 1) * size);
    return part.some((x) => x == null) ? null : part.reduce<number>((x, y) => x + y!, 0);
  });
}
function Density({ s }: { s: Series }) {
  const [index, set] = useState(0),
    [hour, select] = useState(6);
  const size = [1, 2, 3, 6, 12][index]!;
  const p = s.points.slice(-144);
  const bins = buckets(p, size),
    hours = buckets(p, 12);
  const fine = buckets(p.slice(hour * 12, hour * 12 + 12), 2);
  const peak = Math.max(0, ...bins.filter((v) => v != null));
  function bars(
    values: Samples,
    offset: number,
    y: number,
    stride: number,
    max: number,
    selected: number,
    fill: string,
  ) {
    const ratio = max / Math.max(0.001, ...values.filter((v) => v != null));
    return values.map((v, i) =>
      v == null ? (
        <text key={i} x={offset + i * stride} y={y}>
          ?
        </text>
      ) : (
        <rect
          key={i}
          onClick={() => {
            if (selected >= 0 && values === hours) select(i);
          }}
          x={offset + i * stride}
          y={y - v * ratio}
          width={Math.max(1, stride - Math.min(4, stride * 0.25))}
          height={v * ratio}
          rx="1"
          fill={i === selected ? O : fill}
        />
      ),
    );
  }
  return (
    <>
      <h3>Плотность событий</h3>
      <small>
        {size * 5} мин · пик {bins.every((x) => x == null) ? "—" : show(peak)}
      </small>
      <svg viewBox="0 0 336 158">{bars(bins, 32, 133, 296 / bins.length, 119, bins.indexOf(peak), C)}</svg>
      <Slider name="Интервал" max={4} value={index} set={set} />
      {hours.length === 12 && (
        <>
          <h3>Состав часа</h3>
          <small>{time(s.start + (s.points.length - 145) * 300 + hour * 3600)} · по 10 мин</small>
          <svg viewBox="0 0 336 158">
            {bars(hours, 12, 71, 26, 60, hour, C)}
            {bars(fine, 12, 145, 52, 56, -1, V)}
          </svg>
          <Slider name="Час" max={11} value={hour} set={select} />
        </>
      )}
      <small>Оценки прироста счётчика по полным окнам. Пропущенный интервал не суммируется.</small>
    </>
  );
}
function Freshness({ s }: { s: Series }) {
  const a = s.points.slice(-30),
    i = a.reduce<number>((last, v, i) => (v == null ? last : i), -1);
  if (i < 0 || a.length < 2) return <p>Нет свежих точек</p>;
  const x = 32 + (i * 296) / (a.length - 1);
  return (
    <>
      <h3>Возраст показаний</h3>
      <svg viewBox="0 0 336 158">
        <rect x={x} y="14" width={328 - x} height="119" fill={S} opacity=".18" />
        <g transform="translate(32 14)">
          <Trace a={a} w={296} h={119} />
        </g>
        <circle cx={x} cy={133 - domain(a)(a[i]!) * 119} r="4" fill={O} />
      </svg>
      <small>От последнего замера до конца ряда · {show((a.length - 1 - i) * s.step, "s")}</small>
    </>
  );
}

function Gaps({ s }: { s: Series }) {
  const a = s.points.slice(-24);
  return (
    <>
      <h3>Пропуски сигнала</h3>
      <svg viewBox="0 0 336 158">
        <g transform="translate(32 14)">
          <Trace a={a} w={296} h={119} />
        </g>
        <text x="32" y="152" fontSize="11">
          −{(a.length - 1) * s.step} с
        </text>
        <text x="328" y="152" textAnchor="end" fontSize="11">
          конец ряда
        </text>
      </svg>
      <small>
        Нет замера · {a.filter((x) => x == null).length} из {a.length}. Разрывы оставлены пустыми.
      </small>
    </>
  );
}
