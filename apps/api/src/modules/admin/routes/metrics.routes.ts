import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { AppError } from "../../../lib/errors";
import { requireAdmin, adminOf } from "../admin.middleware";
import { registry, targets, periods, sizes, type Definition } from "./metrics.registry";

const settings = () => ({
  monitoring: process.env.OPERATIONS_MONITORING === "true",
  smtp: process.env.MAIL_TRANSPORT_ENABLED === "true",
  panel: process.env.REMNAWAVE_ENABLED === "true",
});
type Sample = [number, string];
const sample = z.tuple([z.number().finite(), z.string().max(50)]);
const response = z.object({
  status: z.literal("success"),
  data: z.object({
    resultType: z.enum(["vector", "matrix"]),
    result: z
      .array(
        z.object({
          metric: z.record(z.string(), z.string()),
          value: sample.optional(),
          values: z.array(sample).max(720).optional(),
        }),
      )
      .max(480),
  }),
});
const now = () => Math.floor(Date.now() / 1000);
function numeric(raw?: Sample, signed = false) {
  if (!raw || !raw[1].trim()) return null;
  const value = Number(raw[1]);
  return Number.isFinite(value) && (signed || value >= 0) ? value : null;
}
async function query(params: URLSearchParams, signal: AbortSignal, history = false) {
  const result = await fetch("http://prometheus:9090/api/v1/" + (history ? "query_range" : "query"), {
    method: "POST",
    body: params,
    signal,
    redirect: "error",
    headers: { Accept: "application/json" },
  });
  if (!result.ok || !result.body) {
    await result.body?.cancel();
    throw Error();
  }
  const chunks: Buffer[] = [];
  let size = 0;
  const reader = result.body.getReader();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if ((size += value.byteLength) > 512 * 1024) throw Error();
      chunks.push(Buffer.from(value));
    }
  } finally {
    await reader.cancel();
  }
  const payload = JSON.parse(Buffer.concat(chunks).toString());
  if (payload.warnings?.length) throw Error();
  const parsed = response.parse(payload).data;
  if (parsed.resultType !== (history ? "matrix" : "vector")) throw Error();
  return parsed.result;
}

// Bounded demand-driven fan-in. Authentication is always outside the aggregate cache.
export function coalescer() {
  type Flight = { controller: AbortController; users: number; task: Promise<unknown> };
  const running = new Map<string, Flight>();
  const cache = new Map<string, { until: number; value: unknown }>();
  return async function read(key: string, caller: AbortSignal, load: (signal: AbortSignal) => Promise<unknown>) {
    const cached = cache.get(key);
    if (caller.aborted) throw new AppError(503, "UNAVAILABLE");
    if (cached && cached.until > performance.now()) return cached.value;
    let job = running.get(key);
    if (!job) {
      if (running.size >= 4) throw new AppError(503, "UNAVAILABLE");
      const controller = new AbortController();
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(4500)]);
      const task = load(signal)
        .then((value) => {
          if (!signal.aborted) {
            cache.delete(key);
            if (cache.size >= 32) cache.delete(cache.keys().next().value!);
            cache.set(key, { until: performance.now() + 5000, value });
          }
          return value;
        })
        .finally(() => running.delete(key));
      job = { users: 0, controller, task };
      running.set(key, job);
    }
    const flight = job;
    flight.users++;
    const release = () => {
      if (--flight.users === 0) flight.controller.abort();
    };
    caller.addEventListener("abort", release, { once: true });
    try {
      return await flight.task;
    } finally {
      caller.removeEventListener("abort", release);
      if (!caller.aborted) release();
    }
  };
}
const label = (id: string, expr: string) => "label_replace((" + expr + '),"oc","' + id + '","","")';
const enabled = (d: Definition, config: ReturnType<typeof settings>) =>
  config.monitoring && (!d.feature || config[d.feature]);
const db = "postgres-operations";
async function snapshot(config: ReturnType<typeof settings>, signal: AbortSignal) {
  const definitions = [...registry.values()];
  const expressions = definitions
    .filter((d) => enabled(d, config) && d.group !== "growth")
    .map((d) => label(d.id, d.expression));
  expressions.push(
    ...targets
      .filter((j) => j !== "notifications" || config.smtp)
      .map((j) => label("at_" + j, 'timestamp(up{job="' + j + '"})')),
  );
  for (const size of sizes) expressions.push(label(size, "mzt_" + size + '{job="postgres-operations"}'));
  const readings = new Map<string, Sample>();
  const ambiguous = new Set<string>();
  let failed = false;
  if (config.monitoring) {
    try {
      const rows = await query(
        new URLSearchParams({ query: expressions.join(" or "), timeout: "4s", limit: "481" }),
        signal,
      );
      for (const row of rows) {
        const id = row.metric.oc;
        if (!id || !row.value) throw Error();
        const key = sizes.includes(id) ? id + "_" + row.metric.relation : id;
        if (readings.has(key) || ambiguous.has(key)) {
          readings.delete(key);
          ambiguous.add(key);
          continue;
        }
        readings.set(key, row.value);
      }
    } catch {
      readings.clear();
      failed = true;
    }
  }
  const at = now();
  const get = (id: string) => numeric(readings.get(id), id === "database_growth_bytes_per_second");
  const values = definitions.map((d) => {
    const grouped = d.source === db && d.group !== db;
    const disabled = !enabled(d, config);
    const sampled = get("at_" + d.source);
    const last = grouped ? get(d.group + "_success") : sampled;
    const ok = get("up_" + d.source) === 1;
    const raw = get(d.id);
    const conflict =
      ambiguous.has(d.id) ||
      ambiguous.has("at_" + d.source) ||
      ambiguous.has("up_" + d.source) ||
      (grouped && (ambiguous.has(d.group + "_up") || ambiguous.has(d.group + "_success")));
    const status = disabled
      ? "disabled"
      : failed || conflict || !sampled
        ? "unavailable"
        : at - sampled > 2 * (d.source === "worker" ? 10 : 30)
          ? "stale"
          : !ok && !d.id.startsWith("up_")
            ? "unavailable"
            : grouped && (get(d.group + "_up") !== 1 || !last || at - last > d.seconds * 2 + 30)
              ? last
                ? "stale"
                : "unavailable"
              : raw === null
                ? "unknown"
                : "available";
    return {
      id: d.id,
      status,
      value: status === "available" ? raw : null,
      observedAt: disabled || conflict ? null : sampled,
      lastSuccess: disabled || conflict ? null : grouped ? last : ok && raw !== null ? sampled : null,
    };
  });
  return { config, at, values };
}

function guarded(d: Definition) {
  const source = 'up{job="' + d.source + '"}';
  let expression =
    "(" +
    d.expression +
    ") and on() (time()-timestamp(" +
    source +
    ") <= " +
    (d.source === "worker" ? 15 : 45) +
    ")";
  // The deployed contract has one target per job. Never aggregate ambiguous replicas
  // into apparently valid historical readings, including availability samples.
  expression += " and on() (count(" + source + ") == 1)";
  if (!d.id.startsWith("up_")) expression += " and on() (" + source + " == 1)";
  if (d.source === db && d.group !== db) {
    const group = '{job="postgres-operations",group="' + d.group + '"}';
    expression +=
      " and on() (mzt_snapshot_up" +
      group +
      " == 1) and on() (time()-mzt_snapshot_last_success_timestamp_seconds" +
      group +
      " <= " +
      (2 * d.seconds + 30) +
      ")";
  }
  return expression;
}
async function series(d: Definition, period: number, signal: AbortSignal) {
  const step = d.id.endsWith("_events") ? 300 : Math.max(d.seconds, Math.ceil(period / 719));
  const end = Math.floor(now() / step) * step;
  const start = end - Math.floor(period / step) * step;
  const expression = guarded(d);
  const points = new Map<number, number | null>();
  try {
    const rows = await query(
      new URLSearchParams({
        query: expression,
        start: String(start),
        end: String(end),
        step: String(step),
        limit: "2",
        timeout: "4s",
      }),
      signal,
      true,
    );
    if (rows.length > 1) throw Error();
    for (const point of rows[0]?.values ?? [])
      points.set(point[0], numeric(point, d.id === "database_growth_bytes_per_second"));
  } catch {
    return { status: "unavailable", points: [] };
  }
  const samples = Array.from({ length: (end - start) / step + 1 }, (_, i) => points.get(start + i * step) ?? null);
  return {
    id: d.id,
    step,
    start,
    end,
    status: samples.some((v) => v !== null) ? "available" : "unknown",
    points: samples,
  };
}

async function tiles(signal: AbortSignal) {
  const ids = ["public_p95", "admin_p95", "jobs_ready", "database_bytes"];
  const end = Math.floor(now() / 300) * 300,
    start = end - 3300;
  const result: Record<string, (number | null)[]> = {};
  const ambiguous = new Set<string>();
  const expressions = ids.map((id) => label(id, guarded(registry.get(id)!)));
  try {
    const rows = await query(
      new URLSearchParams({
        query: expressions.join(" or "),
        start: String(start),
        end: String(end),
        step: "300",
        limit: "5",
        timeout: "4s",
      }),
      signal,
      true,
    );
    for (const { metric, values } of rows) {
      const key = metric.oc;
      if (!key || !ids.includes(key)) throw Error();
      if (result[key] || ambiguous.has(key)) {
        ambiguous.add(key);
        delete result[key];
        continue;
      }
      const points = Array(12).fill(null);
      for (const sample of values ?? []) {
        const i = (sample[0] - start) / 300;
        if (Number.isInteger(i) && i >= 0 && i < 12) points[i] = numeric(sample);
      }
      result[key] = points;
    }
    return { start, step: 300, result };
  } catch {
    return { result: {} };
  }
}
async function pulse(signal: AbortSignal) {
  const end = Math.floor(now() / 30) * 30,
    start = end - 870;
  const jobs = targets.filter((job) => job !== "notifications");
  const result: Record<string, (number | null)[]> = {};
  for (const job of jobs) result[job] = Array(30).fill(null);
  try {
    const clauses = jobs.map((job) => "(" + guarded(registry.get("up_" + job)!) + ")");
    const rows = await query(
      new URLSearchParams({
        query: clauses.join(" or "),
        start: String(start),
        end: String(end),
        step: "30",
        limit: "8",
        timeout: "4s",
      }),
      signal,
      true,
    );
    const seen = new Set<string>();
    const ambiguous = new Set<string>();
    for (const { metric, values } of rows) {
      const job = metric.job;
      if (!job || !jobs.includes(job)) continue;
      if (seen.has(job) || ambiguous.has(job)) {
        ambiguous.add(job);
        result[job] = Array(30).fill(null);
        continue;
      }
      seen.add(job);
      for (const sample of values ?? []) {
        const i = (sample[0] - start) / 30;
        if (Number.isInteger(i) && i >= 0 && i < 30) result[job]![i] = numeric(sample);
      }
    }
    return { start, step: 30, result };
  } catch {
    return { result: {} };
  }
}
export const metricsRoutes: FastifyPluginAsync = async (app) => {
  const read = coalescer();
  const schema = z
    .object({
      metric: z.string().max(96).optional(),
      period: z.enum(["900", "3600", "21600", "43200", "86400"]).optional(),
    })
    .strict();
  for (const action of ["capabilities", "snapshot", "history", "pulse", "tiles"]) {
    app.get("/operations/metrics/" + action, { preHandler: requireAdmin() }, async (req, reply) => {
      if (adminOf(req).role !== "OWNER") throw new AppError(403, "FORBIDDEN");
      const checked = schema.safeParse(req.query);
      if (!checked.success) throw new AppError(400, "VALIDATION_ERROR");
      const input = checked.data;
      const config = settings();
      const d = registry.get(input.metric ?? "");
      if (action === "history" ? !d || !input.period : Object.keys(input).length > 0)
        throw new AppError(400, "VALIDATION_ERROR");
      if (action === "capabilities")
        return {
          config,
          periods,
          limit: 720,
          definitions: [...registry.values()].map(({ id, seconds, group, unit, source, dimension, feature }) => ({
            id,
            seconds,
            group,
            unit,
            source,
            dimension,
            feature,
          })),
        };
      if (d && !enabled(d, config)) return { status: "disabled", points: [] };
      const abort = new AbortController();
      const close = () => abort.abort();
      reply.raw.once("close", close);
      try {
        return await read(JSON.stringify([config, action, input.metric, input.period]), abort.signal, (signal) =>
          action === "tiles"
            ? config.monitoring
              ? tiles(signal)
              : Promise.resolve({ result: {} })
            : action === "pulse"
              ? config.monitoring
                ? pulse(signal)
                : Promise.resolve({ result: {} })
              : d
                ? series(d, Number(input.period), signal)
                : snapshot(config, signal),
        );
      } finally {
        reply.raw.off("close", close);
      }
    });
  }
};
