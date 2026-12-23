import { Fragment, useState, useRef, useLayoutEffect, type CSSProperties } from "react";
import { Button } from "@vpn/ui";
import { useSearchParams } from "react-router";
import { labels, show, states, title, type Reading, type Definition } from "./data";

export const idx = (n: number) => Array.from({ length: n }, (_, i) => i);
export const K = "var(--ink)",
  G = "var(--ok)",
  V = "var(--acc)",
  O = "var(--mz-warning)",
  C = "var(--mz-info)",
  R = "var(--bad)",
  S = "var(--mute)";
export const color = (v: string) => ({ "--c": v }) as CSSProperties;
export function Slider({
  name,
  max,
  value,
  set,
}: {
  name: string;
  max: number;
  value: number;
  set: (n: number) => void;
}) {
  return (
    <label className="oc-range">
      {name}
      <input
        aria-label={name}
        type="range"
        min="0"
        max={max}
        value={value}
        onChange={(e) => set(e.currentTarget.valueAsNumber)}
      />
    </label>
  );
}
export type Values = Record<string, Reading>;
export function Garden({ values }: { values: Values }) {
  const [j, set] = useState(2);
  const ids = ["jobs_ready", "mail_available", "access_due", "adoption_due", "campaign_pending"];
  const a = ids.map((k) => values[k]?.value ?? null);
  const scale = Math.max(5, Math.ceil(Math.max(...a.map((v) => v ?? 0)) / 8));
  return (
    <article>
      <h2>Сад очередей</h2>
      <b>
        {labels[ids[j]!]} · {show(a[j])}
      </b>
      <svg viewBox="0 0 336 158" aria-label="Пять отдельных очередей">
        <path d="M23 140H310" stroke={K} strokeWidth="2" />
        {a.map((v, i) => {
          const x = 40 + i * 64,
            c = i === j ? G : K,
            n = Math.ceil((v ?? 0) / scale);
          return (
            <g key={i} onClick={() => set(i)} style={{ cursor: "pointer" }}>
              <rect x={x - 30} width="60" height="150" fill="transparent" />
              {v == null ? (
                <text x={x} y="128" textAnchor="middle">
                  ?
                </text>
              ) : (
                <>
                  <line x1={x} x2={x} y1="140" y2={136 - n * 15} stroke={c} strokeWidth="2" />
                  {idx(n).map((k) => {
                    const y = 126 - 15 * k,
                      d = k % 2 ? 15 : -15;
                    return (
                      <Fragment key={k}>
                        <line x1={x} x2={x + d} y1={y} y2={y - 8} stroke={c} strokeWidth="2" />
                        <circle cx={x + d} cy={y - 8} r="6" fill={i === j ? G : C} />
                      </Fragment>
                    );
                  })}
                  <circle cx={x} cy={136 - n * 15} r="4" fill={i === j ? O : K} />
                </>
              )}
            </g>
          );
        })}
      </svg>
      <Slider name="Поток" max={4} value={j} set={set} />
      <small>Почка · до {scale} задач. Знак вопроса · нет замера.</small>
    </article>
  );
}
export function Pool({ values: v }: { values: Values }) {
  const n = v.postgres_connections?.value,
    m = v.postgres_max_connections?.value;
  const ratio = n != null && m ? n / m : null;
  return (
    <article>
      <h2>Соединения PostgreSQL</h2>
      <svg viewBox="0 0 336 158">
        <circle cx="84" cy="77" r="58" stroke="var(--line)" fill="none" strokeWidth="16" />
        {ratio != null && (
          <circle
            cx="84"
            cy="77"
            r="58"
            stroke={ratio > 0.85 ? O : G}
            fill="none"
            pathLength="1"
            strokeDasharray={ratio + " 1"}
            strokeWidth="16"
            transform="rotate(-90 84 77)"
          />
        )}
        <text x="84" y="83" fontSize="18" textAnchor="middle">
          {ratio == null ? "—" : Math.round(ratio * 100) + "%"}
        </text>
        <text x="177" y="71">
          {show(n)} из {show(m)}
        </text>
        <text x="177" y="96">
          Блокировки · {show(v.lock_waiters?.value)}
        </text>
      </svg>
      <small>Предел сервера PostgreSQL. Отдельно указаны ожидающие блокировку.</small>
    </article>
  );
}
export function Ring({ value }: { value: number | null }) {
  return (
    <article>
      <h2>Занято на диске</h2>
      <div className="seg40">
        <svg viewBox="0 0 200 200">
          {idx(40).map((i) => (
            <line
              key={i}
              className={value != null && i < Math.round(value * 40) ? "on" : ""}
              x1="100"
              x2="100"
              y1="10"
              y2="28"
              transform={"rotate(" + 9 * i + " 100 100)"}
              style={{ "--n": i } as CSSProperties}
            />
          ))}
        </svg>
        <div>
          <b>{value == null ? "—" : Math.round(value * 100) + "%"}</b>
          <small>Хранилище</small>
        </div>
      </div>
    </article>
  );
}
export function Errors({ rows, v }: { rows: Definition[]; v: Values }) {
  const [j, set] = useState(2);
  return (
    <article>
      <h2>Ошибки API · 5xx</h2>
      <b>
        {rows[j]?.dimension} · {show(v[rows[j]!.id]?.value, "%")}
      </b>
      <svg viewBox="0 0 336 158">
        {rows.map((d, i) => {
          const y = 17 + (i / 3) * 119,
            x = v[d.id]?.value;
          return (
            <g key={i} onClick={() => set(i)} opacity={i === j ? 1 : 0.65}>
              <rect y={y - 12} width="336" height="32" fill="transparent" />
              <text x="3" y={y + 7} fontSize="11">
                {d.dimension === "/api/me/subscription" ? "Подписка" : d.dimension?.split("/").pop()}
              </text>
              <rect x="78" y={y - 5} width="184" height="16" rx="4" fill="var(--line)" />
              {x != null && (
                <rect x="78" y={y - 5} width={184 * Math.min(1, x / 5)} height="16" rx="4" fill={x > 1 ? R : G} />
              )}
              <text x="333" y={y + 7} fontSize="11" textAnchor="end">
                {show(x, "%")}
              </text>
            </g>
          );
        })}
      </svg>
      <Slider name="Маршрут" max={3} value={j} set={set} />
      <small>{rows[0]?.source} · шкала до 5 %</small>
    </article>
  );
}
export function Storage({ rows, v, pick }: { rows: Definition[]; v: Values; pick: (id: string) => void }) {
  const [type, change] = useState("table_bytes_");
  const [selected, select] = useState<string | null>(null);
  const data = rows
    .filter((d) => d.id.startsWith(type) && v[d.id]?.value != null)
    .sort((a, b) => v[b.id]!.value! - v[a.id]!.value!)
    .slice(0, 4);
  const j = Math.max(0, data.findIndex((d) => d.id === selected));
  const set = (i: number) => select(data[i]?.id ?? null);
  const a = data.map((d) => v[d.id]!.value!);
  const total = a.reduce((x, y) => x + y, 0);
  const w = (240 * (a[0] ?? 0)) / total,
    b = (240 * (a[1] ?? 0)) / total,
    h = (108 * (a[2] ?? 0)) / ((a[2] ?? 0) + (a[3] ?? 0) || 1);
  const tiles = [
    [30, 21, w, 108],
    [30 + w, 21, b, 108],
    [30 + w + b, 21, 240 - w - b, h],
    [30 + w + b, 21 + h, 240 - w - b, 108 - h],
  ];
  return (
    <article>
      <h2>Структура хранения</h2>
      <div className="oc-tools">
        {["table_bytes_", "index_bytes_"].map((t, i) => (
          <Button
            key={t}
            aria-pressed={type === t}
            onClick={() => {
              change(t);
              select(null);
            }}
          >
            {i ? "Индексы" : "Таблицы"}
          </Button>
        ))}
      </div>
      {total > 0 ? (
        <>
          <svg viewBox="0 0 300 150">
            {data.map((d, i) => {
              const [x, y, width, height] = tiles[i]! as [number, number, number, number];
              return (
                <g key={d.id} onClick={() => set(i)}>
                  <rect
                    x={x + 2}
                    y={y + 2}
                    rx="8"
                    width={Math.max(0, width - 4)}
                    height={Math.max(0, height - 4)}
                    fill={j === i ? O : K}
                  />
                  {width > 46 && height > 24 && (
                    <text
                      style={{ fill: "var(--paper)" }}
                      x={x + width / 2}
                      y={y + height / 2 + 4}
                      textAnchor="middle"
                    >
                      {Math.round((a[i]! / total) * 100)}%
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
          <Slider name="Сегмент" value={Math.min(data.length - 1, j)} set={set} max={data.length - 1} />
          {data[j] && (
            <Button onClick={() => pick(data[j]!.id)}>
              {data[j].dimension} · {show(a[j], "B")}
            </Button>
          )}
        </>
      ) : (
        <p>{data.length ? "Измеренный размер выбранных объектов — 0 Б" : "Нет размеров"}</p>
      )}
      <small>Доли среди четырёх крупнейших доступных объектов выбранного типа.</small>
    </article>
  );
}
export function Expansion({ rows, v }: { rows: Definition[]; v: Values }) {
  const [params, update] = useSearchParams();
  const id = params.get("detail");
  const row = rows.find((d) => d.id === id);
  const [last, remember] = useState(row);
  const d = row ?? last;
  const frame = useRef<HTMLDivElement>(null),
    panel = useRef<HTMLDivElement>(null);
  function select(key?: string) {
    const p = new URLSearchParams(params);
    if (key) p.set("detail", key);
    else p.delete("detail");
    update(p, { replace: !key });
  }
  useLayoutEffect(() => {
    const root = frame.current!,
      el = panel.current!;
    if (!d) return;
    const btn = root.querySelector<HTMLButtonElement>('[data-id="' + d.id + '"]');
    if (!btn) return;
    const a = btn.getBoundingClientRect(),
      q = root.getBoundingClientRect();
    const initial = {
      left: a.left - q.left - root.clientLeft + "px",
      top: a.top - q.top - root.clientTop + "px",
      width: a.width + "px",
      height: a.height + "px",
    };
    if (row) {
      remember(row);
      el.hidden = false;
      el.style.transition = "none";
      Object.assign(el.style, initial);
      void el.offsetWidth;
      el.style.transition = "";
      el.classList.add("open");
      Object.assign(el.style, { left: "0", top: "0", width: "100%", height: "100%" });
      el.querySelector("button")?.focus({ preventScroll: true });
    } else {
      el.classList.remove("open");
      Object.assign(el.style, initial);
      btn.focus({ preventScroll: true });
      const t = setTimeout(
        () => {
          el.hidden = true;
          remember(undefined);
        },
        matchMedia("(prefers-reduced-motion:reduce)").matches ? 0 : 500,
      );
      return () => clearTimeout(t);
    }
  }, [id, d?.id]);
  return (
    <article>
      <h2>Последний снимок</h2>
      <div
        className="sx"
        ref={frame}
        onKeyDown={(e) => {
          if (e.key === "Escape" && row) select();
        }}
      >
        <div className="sxl" inert={!!row}>
          {rows.map((r) => (
            <Button className="sxc" key={r.id} data-id={r.id} onClick={() => select(r.id)}>
              <b>{title(r)}</b>
              <span>{show(v[r.id]?.value, r.unit)}</span>
            </Button>
          ))}
        </div>
        <div ref={panel} hidden className="sxd">
          {d && (
            <>
              <div className="sxh">
                <b>{title(d)}</b>
                <span>{show(v[d.id]?.value, d.unit)}</span>
              </div>
              <div className="sxe">
                <p>
                  {states[v[d.id]?.status ?? "unknown"]} · {d.source} · каждые {d.seconds} с
                </p>
                <p>Последний успех · {show(v[d.id]?.lastSuccess, "epoch")}</p>
                <Button onClick={() => select()}>Свернуть</Button>
              </div>
            </>
          )}
        </div>
      </div>
    </article>
  );
}

export function Receipt({ rows, v, pick }: { rows: Definition[]; v: Values; pick: (id: string) => void }) {
  const [cell, set] = useState(2);
  const [relative, change] = useState(false);
  const groups = rows.filter((d) => d.id.startsWith("table_bytes_")).slice(0, 2);
  const matrix = groups.map((d) => [d.id, "index_bytes_" + d.dimension]);
  const max = Math.max(1, ...matrix.flat().map((id) => v[id]?.value ?? 0));
  const selected = matrix.flat()[cell]!;
  return (
    <article>
      <h2>Сводка до чека</h2>
      <div className="oc-tools">
        {["Размер", "Доля в строке"].map((x, i) => (
          <Button key={x} aria-pressed={relative === !!i} onClick={() => change(!!i)}>
            {x}
          </Button>
        ))}
      </div>
      <table className="pivot">
        <thead>
          <tr>
            <th>Объект</th>
            <th>Данные</th>
            <th>Индекс</th>
          </tr>
        </thead>
        <tbody>
          {matrix.map((ids, i) => {
            const total = ids.every((id) => v[id]?.value != null)
              ? ids.reduce((sum, id) => sum + v[id]!.value!, 0)
              : 0;
            return (
              <tr key={i}>
                <td>{groups[i]!.dimension}</td>
                {ids.map((id, j) => {
                  const n = v[id]?.value;
                  return (
                    <td key={id}>
                      <Button
                        className="heat"
                        style={{ "--share": (n ?? 0) / max } as CSSProperties}
                        onClick={() => set(2 * i + j)}
                        aria-pressed={cell === 2 * i + j}
                      >
                        {relative ? show(total && n != null ? n / total : null, "ratio") : show(n, "B")}
                      </Button>
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
      <b>
        {groups[cell >> 1]?.dimension} · {cell % 2 ? "Индекс" : "Данные"}
      </b>
      <small>
        {show(v[selected]?.value, "B")} · {show(v[selected]?.lastSuccess, "epoch")}
      </small>
      <Button onClick={() => pick(selected)}>История объекта</Button>
    </article>
  );
}
