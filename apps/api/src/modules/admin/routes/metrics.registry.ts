import { tables } from "../../../lib/operational-metrics";

export const periods = [900, 3600, 21600, 43200, 86400];
export type Definition = {
  id: string;
  source: string;
  unit: string;
  seconds: number;
  group: string;
  expression: string;
  dimension?: string;
  feature?: "panel" | "smtp";
};
export const registry = new Map<string, Definition>();

function add(id: string, expression: string, source: string, unit: string, group = source, dimension?: string) {
  const seconds = group === "growth" ? 900 : group === "slow" ? 300 : source === "worker" ? 10 : 30;
  // Durable backlog/review/cooldown records remain visible even when dispatch is disabled.
  // Live observations and transport-specific rates do not.
  const feature =
    source === "notifications" || id === "mail_ready_seconds"
      ? "smtp"
      : (source === "worker" && id.startsWith("panel_")) ||
          ["panel_observation_age_seconds", "discovery_lag_seconds", "inventory_lag_seconds"].includes(id)
        ? "panel"
        : undefined;
  registry.set(id, { id, expression, source, unit, seconds, group, dimension, feature });
}

const db = "postgres-operations";
const selectors = (group: string, unit: string, names: string) => {
  for (const name of names.split(" ")) add(name, "mzt_" + name + '{job="postgres-operations"}', db, unit, group);
};
selectors(
  "regular",
  "count",
  "queue_depth expired_leases postgres_connections postgres_max_connections lock_waiters jobs_ready jobs_delayed jobs_running jobs_abandoned jobs_retry jobs_review assignments_paused contact_reviews contact_review_age_unknown access_backlog access_due adoption_backlog adoption_due panel_cooldowns_active mail_available mail_delayed mail_exhausted",
);
selectors(
  "regular",
  "s",
  "oldest_ready_seconds worker_heartbeat_age_seconds panel_observation_age_seconds wal_archive_age_seconds paused_age_seconds ready_lag_seconds drift_lag_seconds paid_ready_lag_seconds contact_review_age_seconds calendar_lag_seconds publication_lag_seconds panel_cooldown_seconds mail_ready_seconds",
);
selectors("regular", "count", "wal_archive_failures");
selectors("regular", "B", "wal_bytes_total");
selectors(
  "slow",
  "count",
  "payment_backlog unallocated_captures panel_drift campaign_recipients campaign_pending deadlocks_total",
);
selectors("slow", "B", "database_bytes temp_bytes_total");
selectors("slow", "s", "discovery_lag_seconds inventory_lag_seconds");
selectors(db, "flag", "postgres_up backup_enabled panel_enabled");
selectors(db, "ratio", "disk_used_ratio");
selectors(db, "s", "backup_age_seconds logical_backup_age_seconds restore_verification_age_seconds");
for (const scope of ["public", "admin"])
  add(
    "tls_" + scope,
    'mzt_tls_certificate_seconds{job="postgres-operations",origin="' + scope + '"}',
    db,
    "s",
    db,
    scope,
  );
for (const group of ["regular", "slow", "growth"]) {
  add(group + "_up", 'mzt_snapshot_up{job="postgres-operations",group="' + group + '"}', db, "flag");
  add(
    group + "_success",
    'mzt_snapshot_last_success_timestamp_seconds{job="postgres-operations",group="' + group + '"}',
    db,
    "epoch",
  );
}
for (const name of [
  "worker_progress_ready",
  "worker_listener_fallback",
  "panel_admitted",
  "panel_route_current",
  "panel_check_ok",
  "panel_last_success_timestamp_seconds",
])
  add(name, "mzt_" + name + '{job="worker"}', "worker", name.endsWith("seconds") ? "epoch" : "flag");
export const targets = ["public-api", "admin-api", "worker", "notifications", db];
for (const job of targets) add("up_" + job, 'up{job="' + job + '"}', job, "flag");
for (const [key, job, family] of [
  ["public", "public-api", "http"],
  ["admin", "admin-api", "http"],
  ["panel", "worker", "panel_http"],
  ["smtp", "notifications", "smtp"],
] as const) {
  const selector = '{job="' + job + '"}';
  const count = "mzt_" + family + (family === "http" ? "_requests_total" : "_total");
  const hist = "mzt_" + family + (family === "http" ? "_duration" : "") + "_seconds_bucket";
  const rate = (filter = "") => "sum(rate(" + count + '{job="' + job + '"' + filter + "}[5m]))";
  add(key + "_rate", rate(), job, "/s");
  add(key + "_events", "sum(increase(" + count + selector + "[5m]))", job, "5min");
  for (const q of [50, 95, 99])
    add(
      key + "_p" + q,
      "histogram_quantile(" + q / 100 + ",sum by (le)(rate(" + hist + selector + "[5m])))",
      job,
      "s",
    );
  for (const label of family === "http"
    ? ["4xx", "5xx"]
    : ["ok", "auth", "limited", "rejected", "server", "transport"])
    add(key + "_" + label, rate(',result="' + label + '"'), job, "/s", job, label);
  if (family === "http") {
    for (const route of key === "public"
      ? ["auth/me", "orders", "me/subscription", "plans"]
      : ["me", "dashboard", "orders", "users"]) {
      const f = ',route="/api/' + route + '"';
      add(
        key + "_errors_" + route.replaceAll("/", "_"),
        "100 * (" + rate(f + ',result="5xx"') + " or vector(0)) / " + rate(f),
        job,
        "%",
        job,
        "/api/" + route,
      );
    }
    for (const metric of ["webhook_requests_total", "webhook_persistence_failures_total"])
      add(key + "_" + metric, "mzt_" + metric + selector, job, "count");
  }
}
add("smtp_retries_total", 'mzt_smtp_retries_total{job="notifications"}', "notifications", "count");
for (const key of ["smtp_sends_per_minute", "smtp_retries_per_minute", "database_growth_bytes_per_second"])
  add(key, "mzt_" + key, key.startsWith("smtp") ? "notifications" : db, key.startsWith("smtp") ? "/min" : "B/s");
export const relations = [...tables];
export const sizes = [
  "table_bytes",
  "index_bytes",
  "dead_tuples_estimate",
  "live_tuples_estimate",
  "hot_updates_total",
  "updates_total",
  "autovacuum_age_seconds",
  "autoanalyze_age_seconds",
];
for (const name of sizes)
  for (const relation of relations)
    add(
      name + "_" + relation,
      "mzt_" + name + '{job="postgres-operations",relation="' + relation + '"}',
      db,
      name.endsWith("bytes") ? "B" : name.endsWith("seconds") ? "s" : "count",
      "growth",
      relation,
    );
