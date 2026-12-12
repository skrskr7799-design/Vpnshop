import { BackgroundWake } from "./background";
import { serviceLogger } from "./telemetry";
import Fastify from "fastify";
import { databaseReady } from "../modules/health/health.routes";
import { prisma } from "./prisma";

export async function runPeriodic(service: string, port: number, tick: () => Promise<unknown>, schedule?: () => Promise<number>) {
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
        if (!await databaseReady()) throw new Error("SCHEMA_NOT_READY");
        const due = await deadline();
        if (due <= 0) {
          if (!stopping) await tick(); // one attempt per three seconds, including failures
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
      await tick();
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
