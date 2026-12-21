import { growth, regular, slow, snapshot } from "./lib/operational-metrics";
import { X509Certificate } from "node:crypto";
import { readFile, statfs } from "node:fs/promises";
import { startMetrics } from "./lib/telemetry";
import { prisma } from "./lib/prisma";

const flags = new Set(["backup_on", "panel_on"]);
const proofDirectory = "/state/proofs";
const time = () => Date.now() / 1000;
async function readValue(name: string) {
  const content = await readFile(`${proofDirectory}/${name}`, "utf8").catch(() => "");
  if (!/^[0-9]{1,12}\s*$/.test(content)) return -1;
  const value = Number(content);
  return flags.has(name) ? value : Math.max(-1, time() - value);
}
const safeRecord = (name: string, value: string | number | bigint) => `mzt_${name} ${value}`;

const certificateOrigins = (["public", "admin"] as const).filter(
  origin => process.env[`MONITOR_${origin.toUpperCase()}_TLS`] !== "false",
);

async function certificateMetric(origin: "public" | "admin") {
  let seconds = -1;
  try {
    const pem = await readFile(`/run/secrets/${origin}_cert`);
    const expiresAt = new X509Certificate(pem).validToDate.getTime();
    if (Number.isFinite(expiresAt)) seconds = Math.max(0, Math.floor(expiresAt / 1000 - time()));
  } catch { /* The certificate availability is itself a signal. */ }
  return `mzt_tls_certificate_seconds{origin="${origin}"} ${seconds}`;
}

const current = snapshot("regular", 5000, regular);
const history = snapshot("slow", 300_000, slow);
const storage = snapshot("growth", 900_000, growth);
async function collect() {
  const database = await current();
  const historical = await history();
  const sizes = await storage();
  const volume = await statfs(proofDirectory).catch(() => null);
  return [
    safeRecord("postgres_up", database.length > 2 ? 1 : 0),
    ...database, ...historical, ...sizes,
    safeRecord("disk_used_ratio", volume?.blocks ? 1 - volume.bavail / volume.blocks : -1),
    safeRecord("backup_enabled", process.env.BACKUP_MONITOR === "true" ? 1 : 0),
    safeRecord("panel_enabled", process.env.PANEL_MONITOR === "true" ? 1 : 0),
    safeRecord("backup_age_seconds", await readValue("physical_epoch")),
    safeRecord("logical_backup_age_seconds", await readValue("logical_epoch")),
    safeRecord("restore_verification_age_seconds", await readValue("restore_epoch")),
    ...await Promise.all(certificateOrigins.map(certificateMetric)),
  ].join("\n") + "\n";
}
if (!process.env.METRICS_HOST) throw new Error("Exporter requires the monitoring network address");
await startMetrics(collect);
for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => { void prisma.$disconnect(); });
