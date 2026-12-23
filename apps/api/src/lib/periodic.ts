import { BackgroundWake } from "./background";
import { serviceLogger } from "./telemetry";
import Fastify from "fastify";
import { databaseReady } from "../modules/health/health.routes";
import { prisma } from "./prisma";

type Tick = (canClaim: () => boolean) => Promise<unknown>;

export function smtpBatchSize(url: URL) {
  const values = url.searchParams.getAll("vpnshopBatch");
  if (!values.length) return 4;
  if (values.length !== 1 || !/^[1-4]$/.test(values[0]!)) throw new Error("Invalid SMTP batch limit");
  return Number(values[0]);
}

export async function mailTurn(tick: Tick, stopping: () => boolean, limit: number, start: number) {
  const canClaim = () => !stopping() && performance.now() - start < 1000;
  for (let i = 0; i < Math.min(4, limit) && canClaim(); i++) {
    if (await tick(canClaim) !== true) break;
  }
}

export async function runPeriodic(service: string, port: number, tick: Tick, schedule?: () => Promise<number>, batch = 4) {
  const app = Fastify({ logger: serviceLogger(service), disableRequestLogging: true });
  let stopping = false;
  let lastRun = 0;
  const wake = schedule && new BackgroundWake("mzt_mail_wake", () =>
    app.log.warn({ reasonCode: "MAIL_LISTEN_FALLBACK" }));
  let work: Promise<void> | undefined;
  app.get("/health", async () => ({ status: "ok" }));
  app.get("/ready", async (_req, reply) => {
    const ready = !stopping && lastRun > 0 && Date.now() - lastRun < 30_000 && await databaseReady();
    return reply.code(ready ? 200 : 503).send({ status: ready ? "ready" : "unavailable",
      listener: wake && (wake.listening ? "listening" : "fallback") });
  });
  async function consume(mail: BackgroundWake, deadline: () => Promise<number>) {
    await mail.connect();
    while (!stopping) {
      mail.beginScan();
      const start = performance.now();
      let delay = 3000;
      let minimum = 3000;
      try {
        const due = await deadline();
        if (due <= 0) {
          await mailTurn(tick, () => stopping, batch, start);
        } else {
          delay = Math.min(delay, due);
          minimum = Math.min(delay, 100);
        }
        lastRun = Date.now();
      } catch { app.log.warn({ reasonCode: "BACKGROUND_TICK_FAILED" }); }
      const elapsed = performance.now() - start;
      if (!stopping) await mail.wait(Math.max(10, delay - elapsed), Math.max(10, minimum - elapsed));
    }
  }
  function run() {
    if (stopping || work) return;
    work = (async () => {
      if (!await databaseReady() || stopping) return;
      await tick(() => !stopping);
      lastRun = Date.now();
    })().catch(() => app.log.warn({ reasonCode: "BACKGROUND_TICK_FAILED" })).finally(() => { work = undefined; });
  }
  const interval = wake ? undefined : setInterval(run, 3000);
  async function stop() {
    if (stopping) return;
    stopping = true;
    clearInterval(interval);
    const deadline = setTimeout(() => process.exit(1), 27_000).unref();
    try { await Promise.all([wake?.close(), work]); await app.close(); await prisma.$disconnect(); }
    finally { clearTimeout(deadline); }
  }
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  await app.listen({ host: "0.0.0.0", port });
  if (stopping) return;
  if (wake && schedule) work = consume(wake, schedule);
  else run();
}
