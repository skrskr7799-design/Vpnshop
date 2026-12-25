// RLP-01B isolated pilot. Import only from tests. The builder already
// rejects a research observer outside NODE_ENV=test. No deployment switch.
import type { FastifyRequest, FastifyReply, RouteOptions } from "fastify";
import { AdmissionBudget, resolvedSourceKey, verifiedActorKey, type Realm, type Decision } from "./admission-prototype";
import { registeredPolicy } from "./policy-registry";
import { AppError } from "../lib/errors";

export function identityReadPilot(realm: Realm, now: () => number, actorBurst=14, sourceBurst=400) {
  const source = new AdmissionBudget({ rate: 120, windowMs: 60000, burst: sourceBurst, maxKeys: 64 });
  const actors = new AdmissionBudget({ rate: 14, windowMs: 60000, burst: actorBurst, maxKeys: 64 });
  const earlySeen = new WeakSet<FastifyRequest>(), actorSeen = new WeakSet<FastifyRequest>();
  const stats = { sourceDenied: 0, actorDenied: 0, actorAdmitted: 0 };
  function deny(reply: FastifyReply, decision: Extract<Decision,{allowed:false}>): never {
    reply.header("Retry-After",String(Math.max(1,Math.ceil(decision.retryAfterMs/1000))));
    throw new AppError(decision.reason==="quota"?429:503,
      decision.reason==="quota"?"RATE_LIMIT_EXCEEDED":"ADMISSION_CAPACITY");
  }
  async function early(req: FastifyRequest, reply: FastifyReply) {
    if (earlySeen.has(req)) return;
    earlySeen.add(req);
    const decision=source.take(resolvedSourceKey(req.ip),now());
    if(!decision.allowed) {stats.sourceDenied++; deny(reply,decision);}
  }
  async function actor(req: FastifyRequest, reply: FastifyReply) {
    if(actorSeen.has(req))return;
    actorSeen.add(req);
    const principal=verifiedActorKey(realm,req);
    if(!principal)throw new AppError(401,"UNAUTHENTICATED");
    const decision=actors.take(principal,now());
    if(!decision.allowed) {stats.actorDenied++; deny(reply,decision);}
    stats.actorAdmitted++;
  }
  function observe(route: RouteOptions) {
    const template=realm==="public"?"/api/auth/me":"/api/me";
    const methods=Array.isArray(route.method)?route.method:[route.method];
    if(route.url!==template || !methods.every(method=>method==="GET"||method==="HEAD"))return;
    if(!methods.every(method=>registeredPolicy(realm,method,template)?.operation==="identity-read"))
      throw new Error("Unregistered pilot route");
    // Only this test route replaces its legacy limiter. Other routes retain
    // the old plugin. App-level/encapsulated auth, IP, origin hooks stay intact.
    route.config={...route.config,rateLimit:false};
    const before=route.onRequest, auth=route.preHandler;
    route.onRequest=[...(Array.isArray(before)?before:before?[before]:[]),early];
    route.preHandler=[...(Array.isArray(auth)?auth:auth?[auth]:[]),actor];
  }
  return {observe,stats,source,actors};
}
