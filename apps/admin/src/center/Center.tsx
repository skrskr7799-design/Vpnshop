import { Fragment, useState } from "react";
import { useSearchParams } from "react-router";
import { Button, PageHeader } from "@vpn/ui";
import {
  show,
  states,
  title,
  useRead,
  useVisible,
  view,
  views,
  type Catalog,
  type Definition,
  type Series,
  type Snapshot,
  type View,
} from "./data";
import {
  Garden,
  Receipt,
  Storage,
  Errors,
  Expansion,
  Ring,
  Pool,
  Slider,
  idx,
  color,
  G,
  R,
  S,
  O,
  type Values,
} from "./Figures";
import { History, Trace } from "./History";
import { LiveFeed, TaskBraid } from "./Completion";
import "./center.css";

const sources = ["public-api", "admin-api", "worker", "postgres-operations"];
function Pulse({ v, strip }: { v: Values; strip: boolean }) {
  const [j, set] = useState(1);
  const q = useRead<{ result: Record<string, (number | null)[]> }>("pulse", 30000);
  const points = (id: string) => (q.isError ? [] : (q.data?.result[id] ?? []));
  const health = sources.map((id) => v["up_" + id]?.value);
  const ok = health.every((x) => x === 1),
    bad = health.includes(0);
  if (strip)
    return (
      <article className="stp3">
        <h2>Доступность сбора</h2>
        <div className="stb" style={color(ok ? G : bad ? R : S)}>
          <i />
          <span>{ok ? "Источники отвечают" : bad ? "Есть ошибки сбора" : "Данных недостаточно"}</span>
        </div>
        {sources.map((id, i) => (
          <div key={id} className="sc2">
            <div className="t">
              <i className="dt2" style={color(health[i] == null ? S : health[i] ? G : R)} />
              {id}
              <span>{health[i] == null ? "Нет данных" : health[i] ? "Доступен" : "Сбой сбора"}</span>
            </div>
            <div className="bs">
              {idx(30).map((k) => (
                <i key={k} className={points(id)[k] == null ? "missing" : points(id)[k] ? "" : "b"} />
              ))}
            </div>
          </div>
        ))}
        <small>Последние 15 минут · серый означает отсутствие замера</small>
      </article>
    );
  return (
    <article>
      <h2>Пульс сервисов</h2>
      <b>{sources[j]} · сбор каждые 30 с на шкале</b>
      <svg viewBox="0 0 336 158">
        {sources.map((id, i) => (
          <g key={id} onClick={() => set(i)} opacity={i === j ? 1 : 0.55}>
            <text x="0" y={27 + i * 35} fontSize="11">
              {["Public", "Admin", "Worker", "Exporter"][i]}
            </text>
            {idx(24).map((k) => {
              const n = points(id)[k + 6];
              return (
                <g key={k}>
                  <rect
                    x={64 + k * 11}
                    y={13 + i * 35}
                    width="9"
                    height="20"
                    rx="2"
                    fill={n == null ? "var(--line)" : n === 0 ? R : G}
                  />
                  {n === 0 && (
                    <text x={68 + k * 11} y={26 + i * 35} textAnchor="middle" fontSize="10">
                      ×
                    </text>
                  )}
                </g>
              );
            })}
          </g>
        ))}
      </svg>
      <Slider name="Сервис" max={3} value={j} set={set} />
      <small>× означает ошибку сбора. Пробел не подтверждает простой.</small>
    </article>
  );
}
function Table({ rows, v, pick }: { rows: Definition[]; v: Values; pick: (d: Definition) => void }) {
  const [open, set] = useState(""),
    [sort, order] = useState(0);
  return (
    <article className="wide">
      <table className="tbl xrt">
        <thead>
          <tr>
            <th>
              <Button onClick={() => order(0)}>Показатель</Button>
            </th>
            <th>
              <Button onClick={() => order(sort === 1 ? -1 : 1)}>
                Значение {sort === 1 ? "↓" : sort === -1 ? "↑" : "↕"}
              </Button>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows
            .slice()
            .sort((x, y) =>
              sort
                ? x.unit.localeCompare(y.unit) ||
                  sort * ((v[y.id]?.value ?? -Infinity) - (v[x.id]?.value ?? -Infinity))
                : 0,
            )
            .map((d) => {
              const r = v[d.id],
                o = open === d.id;
              return (
                <Fragment key={d.id}>
                  <tr className={"x1" + (o ? " o" : "")}>
                    <td>
                      <Button aria-expanded={o} onClick={() => set(o ? "" : d.id)}>
                        {title(d)}
                      </Button>
                    </td>
                    <td>{r?.value == null ? states[r?.status ?? "unknown"] : show(r.value, d.unit)}</td>
                  </tr>
                  <tr className="x2">
                    <td colSpan={2}>
                      <div className="xb">
                        <div>
                          {o && (
                            <>
                              {d.group === "growth" && <Mini id={d.id} />}
                              <p>
                                {d.source} · {d.group} · {d.seconds} с<br />
                                Замер · {show(r?.observedAt, "epoch")}
                                <br />
                                Последний успех · {show(r?.lastSuccess, "epoch")}
                              </p>
                              {r?.status !== "disabled" && (
                                <Button onClick={() => pick(d)}>Показать историю</Button>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                    </td>
                  </tr>
                </Fragment>
              );
            })}
        </tbody>
      </table>
    </article>
  );
}
const defaults: Record<View, string> = {
  overview: "public_p95",
  runtime: "public_events",
  background: "jobs_ready",
  storage: "database_bytes",
  reliability: "up_worker",
  integrations: "panel_rate",
};
function Dashboard({ catalog, snap }: { catalog: Catalog; snap: Snapshot }) {
  const [params, update] = useSearchParams();
  const key = params.get("view") ?? "overview";
  const tab = Object.hasOwn(views, key) ? (key as View) : "overview";
  const [period, setPeriod] = useState(3600);
  const all = catalog.definitions;
  const get = (id: string) => all.find((d) => d.id === id)!;
  const v = Object.fromEntries(snap.values.map((r) => [r.id, r])) as Values;
  const focus = get(params.get("plot") ?? "") ?? get(defaults[tab]);
  const overview = tab === "overview";
  const kpis = ["public_p95", "admin_p95", "jobs_ready", "database_bytes"].map(get);
  const rows = overview ? kpis : all.filter((d) => view(d) === tab);
  const value = (id: string) => v[id]?.value ?? null;
  const exceeds = (id: string, limit: number) => {
    const n = value(id);
    return n !== null && n > limit;
  };
  // Current-value portions of existing ops/monitoring/alerts.yml rules.
  // These are attention signals, not an assertion that an Alertmanager alert is firing.
  const thresholds: Record<string, number> = {
    oldest_ready_seconds: 120,
    worker_heartbeat_age_seconds: 60,
    panel_cooldown_seconds: 3600,
    mail_ready_seconds: 900,
    disk_used_ratio: 0.75,
  };
  const issues = all.filter((d) => {
    const n = value(d.id);
    if (n === null) return false;
    if (/^(up_|postgres_up|worker_progress_ready|regular_up|slow_up|growth_up)/.test(d.id)) return n === 0;
    if (["jobs_abandoned", "mail_exhausted", "unallocated_captures", "payment_backlog", "expired_leases",
      "contact_reviews", "jobs_review"].includes(d.id)) return n > 0;
    if (Object.hasOwn(thresholds, d.id)) return exceeds(d.id, thresholds[d.id]!);
    if (d.id.startsWith("tls_")) return n < 1209600;
    if (d.id === "postgres_connections") {
      const max = value("postgres_max_connections");
      return max !== null && max > 0 && n / max > 0.8;
    }
    if (d.id === "panel_observation_age_seconds" || d.id === "panel_drift")
      return snap.config.panel && value("panel_enabled") === 1 && n > (d.id === "panel_drift" ? 0 : 180);
    if (value("backup_enabled") === 1) {
      if (["backup_age_seconds", "logical_backup_age_seconds"].includes(d.id)) return n > 93600;
      if (d.id === "restore_verification_age_seconds") return n > 2678400;
      if (d.id === "wal_archive_age_seconds") return n > 300;
    }
    return false;
  });
  const go = (t: View, d?: Definition) => update({ view: t, ...(d && { plot: d.id }) });
  function pick(d: Definition) {
    go(tab, d);
    requestAnimationFrame(() => document.querySelector<HTMLElement>(".oc .ch2")?.focus());
  }
  return (
    <>
      <nav className="oc-tools" aria-label="Разделы наблюдения">
        {Object.entries(views).map(([id, text]) => (
          <Button key={id} aria-pressed={id === tab} onClick={() => go(id as View)}>
            {text}
          </Button>
        ))}
      </nav>
      <div className="oc-grid">
        {overview && (
          <>
            <Pulse strip v={v} />
            <article>
              <div className="axh">
                <b>Что требует внимания</b>
                <span className="stt" style={color(issues.length ? O : S)}>
                  <i />
                  {issues.length}
                </span>
              </div>
              <ul className="ax">
                {issues.map((d) => (
                  <li key={d.id} style={color(O)}>
                    <i />
                    <span>
                      {title(d)}
                      <small>
                        {d.source} · {show(v[d.id]?.value, d.unit)}
                      </small>
                    </span>
                    <Button onClick={() => go(view(d), d)}>Детали</Button>
                  </li>
                ))}
              </ul>
              {!issues.length && <p>Среди полученных показаний нет срабатываний.</p>}
              <small>Текущие сигналы и ручные проверки, не список активных алертов Alertmanager.</small>
              <small>
                Нет актуальных значений ·{" "}
                {snap.values.filter((r) => r.status !== "disabled" && r.status !== "available").length}
              </small>
              <Tiles kpis={kpis} v={v} />
            </article>
            <Expansion rows={["jobs_ready", "database_bytes", "public_p95"].map(get)} v={v} />
            <LiveFeed snapshot={snap} />
          </>
        )}
        {tab === "background" && (
          <>
            <Garden values={v} />
            <TaskBraid values={v} />
          </>
        )}
        {tab === "reliability" && (
          <>
            <Pulse v={v} strip={false} />
            <article>
              <h2>Хронология снимков</h2>
              <Timeline v={v} />
              <ReliabilityNote />
            </article>
          </>
        )}
        {tab === "storage" && (
          <>
            <Storage rows={rows} v={v} pick={(id) => pick(get(id))} />
            <Receipt rows={rows} v={v} pick={(id) => pick(get(id))} />
            <Ring value={v.disk_used_ratio?.value ?? null} />
          </>
        )}
        {tab === "integrations" && (
          <article>
            <h2>Состояние интеграций</h2>
            <p>Remnawave · {snap.config.panel ? "настроено" : "отключено"}</p>
            <p>SMTP · {snap.config.smtp ? "настроено" : "отключено"}</p>
            <small>
              Ограничения запросов относятся ко всем инсталляциям. Наличие ограничения не подтверждает блокировку
              текущей панели.
            </small>
          </article>
        )}
        {(overview || tab === "runtime") && (
          <>
            <Pool values={v} />
            {(overview ? ["public"] : ["public", "admin"]).map((name) => (
              <Errors key={name} rows={all.filter((d) => d.id.startsWith(name + "_errors_"))} v={v} />
            ))}
          </>
        )}
        <History d={focus} periods={catalog.periods} period={period} setPeriod={setPeriod} />
        <Table key={tab} rows={rows} v={v} pick={pick} />
      </div>
    </>
  );
}
function ReliabilityNote() {
  const [open, set] = useState(false);
  return (
    <div>
      <div className="axh">
        <b>Свидетельства резервирования</b>
        <Button aria-label="Пояснение к копиям" aria-expanded={open} onClick={() => set(!open)}>
          {open ? "−" : "+"}
        </Button>
      </div>
      {open && <p>Отсутствие подтверждения копии не означает ошибку резервирования.</p>}
    </div>
  );
}
function Timeline({ v }: { v: Values }) {
  const [j, set] = useState(0);
  return (
    <div className="oc-tools">
      {["regular", "slow", "growth"].map((g, i) => (
        <Button key={g} aria-pressed={i === j} onClick={() => set(i)}>
          ●　{g}
          {i === j ? "　" + show(v[g + "_success"]?.value, "epoch") : ""}
        </Button>
      ))}
    </div>
  );
}
function Live() {
  const catalog = useRead<Catalog>("capabilities", 300000);
  const snapshot = useRead<Snapshot>("snapshot", 30000, !!catalog.data?.config.monitoring && !catalog.isError);
  if (catalog.isError || snapshot.isError)
    return <p role="status">Связь прервана. Повторим запрос автоматически.</p>;
  if (catalog.data?.config.monitoring === false || snapshot.data?.config.monitoring === false)
    return <p>Мониторинг отключён. Диагностика доступна в разделе «Сервисы».</p>;
  if (!catalog.data || !snapshot.data) return <p>Получаем снимок…</p>;
  return <Dashboard catalog={catalog.data} snap={snapshot.data} />;
}
export default function Center() {
  const visible = useVisible();
  return (
    <section className="oc">
      <PageHeader title="Operations Center" description="Состояние магазина и фоновых операций" />
      {visible ? (
        <Live />
      ) : (
        <p role="status">Обновления приостановлены до возвращения на вкладку и восстановления сети.</p>
      )}
    </section>
  );
}

function Tiles({ kpis, v }: { kpis: Definition[]; v: Values }) {
  const query = useRead<{ result: Record<string, (number | null)[]> }>("tiles", 300000);
  return (
    <div className="kpi">
      {kpis.map((d) => (
        <div key={d.id}>
          <small>{title(d)}</small>
          <b>{show(v[d.id]?.value, d.unit)}</b>
          <em>{states[v[d.id]?.status ?? "unknown"]}</em>
          {!query.isError && query.data?.result[d.id] && (
            <svg viewBox="0 0 100 28">
              <Trace a={query.data.result[d.id]!} w={100} h={28} pad={2} />
            </svg>
          )}
        </div>
      ))}
    </div>
  );
}
function Mini({ id }: { id: string }) {
  const query = useRead<Series>("history?metric=" + encodeURIComponent(id) + "&period=86400", 900000);
  if (query.isError || query.data?.status !== "available") return null;
  return (
    <svg className="sp" viewBox="0 0 64 20" aria-label="История за сутки">
      <Trace a={query.data.points} w={64} h={20} pad={2} />
    </svg>
  );
}
