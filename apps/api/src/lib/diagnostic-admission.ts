// RLP-05C. Bounded independent probe admission, shared across GET/HEAD and
// aliases in one API process. No network trust changes, timers or DB writes.
import type { FastifyRequest, FastifyReply } from "fastify";
import { AdmissionBudget, resolvedSourceKey, type Decision } from "./admission-budget";
import { ResourceLane } from "./resource-lane";
import { AppError } from "./errors";

type Probe = "health" | "ready";
type Scope = "local" | "external";

// Local probes run as often as every five seconds. Keep a separately bounded
// allowance for a direct loopback peer, never just a forwarded client address.
const windowMs = 60_000;
export const diagnosticProfile = "probe-v1" as const;
export const diagnosticPolicy = Object.freeze({
  health: { sourceRate: 60, sourceBurst: 12, totalRate: 120, totalBurst: 24 },
  ready: { sourceRate: 30, sourceBurst: 8, totalRate: 60, totalBurst: 12 },
  local: { rate: 120, burst: 20 },
  maxKeys: 5000,
} as const);

declare module "fastify" {
  interface FastifyContextConfig {
    diagnosticAdmission?: typeof diagnosticProfile;
  }
}

function loopback(ip: string) {
  return ip === "127.0.0.1" || ip === "::1";
}

function scope(req: FastifyRequest, source: string): Scope {
  const peer = req.raw.socket.remoteAddress;
  // The actual socket peer AND the already-resolved client must be loopback.
  // In particular, a trusted remote proxy forwarding 127.0.0.1 is external.
  return peer && loopback(source) && (loopback(peer) || peer === "::ffff:127.0.0.1") ? "local" : "external";
}

function budget(rate: number, burst: number, maxKeys: number) {
  return new AdmissionBudget({rate, windowMs, burst, maxKeys});
}

export function createDiagnosticAdmission(now = () => Math.floor(performance.now())) {
  const pools = {
    health: {
      sources: budget(diagnosticPolicy.health.sourceRate, diagnosticPolicy.health.sourceBurst, diagnosticPolicy.maxKeys),
      total: budget(diagnosticPolicy.health.totalRate, diagnosticPolicy.health.totalBurst, 1),
      local: budget(diagnosticPolicy.local.rate, diagnosticPolicy.local.burst, 1),
    },
    ready: {
      sources: budget(diagnosticPolicy.ready.sourceRate, diagnosticPolicy.ready.sourceBurst, diagnosticPolicy.maxKeys),
      total: budget(diagnosticPolicy.ready.totalRate, diagnosticPolicy.ready.totalBurst, 1),
      local: budget(diagnosticPolicy.local.rate, diagnosticPolicy.local.burst, 1),
    },
  };
  // One outstanding schema-read per scope, no queue; release only when the
  // actual query settles. Separate slots do not reserve physical DB capacity.
  const lanes = {
    local: new ResourceLane({active:1,waiting:0,waitMs:1}),
    external: new ResourceLane({active:1,waiting:0,waitMs:1}),
  };

  function check(reply: FastifyReply, decision: Decision) {
    if (decision.allowed) return;
    reply.header("Retry-After", String(Math.max(1, Math.ceil(decision.retryAfterMs / 1000))));
    if (decision.reason === "quota") throw new AppError(429, "RATE_LIMIT_EXCEEDED");
    throw new AppError(503, "ADMISSION_CAPACITY");
  }

  function admit(kind: Probe, req: FastifyRequest, reply: FastifyReply): Scope {
    const source = resolvedSourceKey(req.ip);
    const group = scope(req, source), p = pools[kind], at = now();
    if (group === "local") {
      check(reply, p.local.take("loopback", at));
    } else {
      // A refused source cannot use up the aggregate allowance of other
      // sources. The source store itself is finite and fails closed.
      check(reply, p.sources.take(source, at));
      check(reply, p.total.take("all", at));
    }
    return group;
  }

  async function ready<T>(req: FastifyRequest, reply: FastifyReply, work: () => Promise<T>) {
    const group = admit("ready", req, reply);
    const result = await lanes[group].run(work);
    if (!result.admitted) throw new AppError(503, "ADMISSION_CAPACITY", 1);
    return result.value;
  }

  return {admit, ready};
}
