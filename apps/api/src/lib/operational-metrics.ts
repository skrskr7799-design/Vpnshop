import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";

type Row = Record<string, number | bigint>;
function format(row: Row, labels = "") {
  return Object.entries(row).map(([key, value]) => {
    if (!/^[a-z][a-z_0-9]*$/.test(key) || !Number.isFinite(Number(value))) throw new Error("Invalid aggregate");
    return `mzt_${key}${labels} ${value}`;
  });
}

// Keep the list closed even if an operator creates arbitrary relations.
export const tables = [
  "PanelObservation","DesiredAssignment","FulfillmentJob","FulfillmentLease","PanelBinding","Subscription",
  "PanelInventory","PanelInventoryFinding","PanelCooldown","ContactQuarantine","PanelAccessAction",
  "NotificationOutbox","AuditLog","AdminCommand","Order","Payment","PaymentTransaction","OrderAllocation",
  "PeriodGrant","WebhookEvent","Session","SessionFamily","VerificationToken","IdentityProof","OAuthFlow",
  "AudienceCampaign","AudienceCampaignRecipient","OfferPublication","CustomerNotice","SupportMessage","SupportEvent",
];

// A scrape deadline alone cannot release a PostgreSQL slot. Respect a shorter
// operator timeout, and restore the session setting on both commit and rollback.
// Leave 200 ms beyond reporting for an in-flight statement to finish naturally.
// The timer starts at SQL execution, not while waiting for a pool slot.
function queryBudget(reportMs: 4000 | 800) {
  return prisma.$queryRaw`
    SELECT set_config('statement_timeout',
      least(nullif(setting::int, 0), ${reportMs + 200}::int)::text, true)
    FROM pg_settings WHERE name = 'statement_timeout'`;
}

export async function regular() {
  // Avoid per-scrape compilation of the large current-revision aggregate.
  // SET LOCAL is confined to this transaction, including on a pooled connection.
  const [, , [row]] = await prisma.$transaction([
    queryBudget(4000),
    prisma.$executeRaw`SET LOCAL jit = off`,
    prisma.$queryRaw<Row[]>`
    SELECT queue_depth, oldest_ready_seconds, expired_leases, worker_heartbeat_age_seconds,
      panel_observation_age_seconds, postgres_connections, postgres_max_connections,
      wal_archive_age_seconds, wal_archive_failures, r.*, m.*,
      (SELECT count(*) FROM pg_locks WHERE NOT granted AND database=(SELECT oid FROM pg_database WHERE datname=current_database())) AS lock_waiters,
      (SELECT wal_bytes::float8 FROM pg_stat_wal) AS wal_bytes_total
    FROM mzt_operational_metrics CROSS JOIN mzt_runtime_metrics r CROSS JOIN mzt_mail_metrics m`,
  ]);
  if (!row) throw new Error("Missing snapshot");
  return format(row);
}

export async function slow() {
  const [, [row]] = await prisma.$transaction([
    queryBudget(800),
    prisma.$queryRaw<Row[]>`
      SELECT payment_backlog, unallocated_captures, panel_drift, r.*,
        pg_database_size(current_database()) AS database_bytes,
        temp_bytes AS temp_bytes_total, deadlocks AS deadlocks_total
      FROM mzt_operational_metrics CROSS JOIN mzt_routine_metrics r
      CROSS JOIN pg_stat_database WHERE datname=current_database()`,
  ]);
  if (!row) throw new Error("Missing snapshot");
  return format(row);
}

export async function growth() {
  const [, rows] = await prisma.$transaction([
    queryBudget(800),
    prisma.$queryRaw<Array<{ relation: string; bytes: bigint; indexes: bigint; dead: bigint;
      live: bigint; vacuum: number; analyze: number; hot: bigint; updates: bigint }>>`
      SELECT relname::text AS relation, pg_table_size(relid) AS bytes, pg_indexes_size(relid) AS indexes,
        n_dead_tup AS dead, n_live_tup AS live, n_tup_hot_upd AS hot, n_tup_upd AS updates,
        coalesce(extract(epoch FROM statement_timestamp()-last_autovacuum),-1)::float8 AS vacuum,
        coalesce(extract(epoch FROM statement_timestamp()-last_autoanalyze),-1)::float8 AS analyze
      FROM pg_stat_user_tables WHERE schemaname='public' AND relname IN (${Prisma.join(tables)})`,
  ]);
  return rows.flatMap(r => tables.includes(r.relation) ? format({
    table_bytes:r.bytes, index_bytes:r.indexes, dead_tuples_estimate:r.dead, live_tuples_estimate:r.live,
    hot_updates_total:r.hot, updates_total:r.updates, autovacuum_age_seconds:r.vacuum, autoanalyze_age_seconds:r.analyze,
  }, `{relation="${r.relation}"}`) : []);
}

// One in-flight query per group. Failed refreshes cannot masquerade as current data.
export function snapshot(group: "regular" | "slow" | "growth", period: number, read: () => Promise<string[]>) {
  let next = 0, success = -1, values: string[] = [];
  const budget = group === "regular" ? 4000 : 800;
  let pending: Promise<void> | undefined;

  function refresh() {
    // Share the response deadline as well as the query. Timing out a scrape must
    // never free the slot for a second query while the first is still running.
    return new Promise<void>(resolve => {
      const deadline = performance.now() + budget;
      const failed = () => {
        values = [];
        next = performance.now() + Math.min(period, 30_000);
        resolve();
      };
      const timer = setTimeout(failed, budget);
      void Promise.resolve().then(read).then(lines => {
        if (performance.now() >= deadline || !lines.length) return failed();
        values = lines;
        success = Date.now() / 1000;
        next = performance.now() + period;
      }).catch(failed).finally(() => {
        clearTimeout(timer);
        pending = undefined;
        resolve();
      });
    });
  }

  return async () => {
    if (performance.now() >= next && !pending) pending = refresh();
    await pending;
    return [`mzt_snapshot_up{group="${group}"} ${Number(values.length > 0)}`,
      `mzt_snapshot_last_success_timestamp_seconds{group="${group}"} ${success}`, ...values];
  };
}
