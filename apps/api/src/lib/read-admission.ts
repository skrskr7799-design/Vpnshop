import type { FastifyRequest, FastifyReply, RouteOptions } from "fastify";
import { AdmissionBudget, resolvedSourceKey, verifiedActorKey, type Realm, type Decision } from "./admission-budget";
import { ResourceLane } from "./resource-lane";
import { AppError } from "./errors";

// Explicit review scope. Neither a path prefix nor a GET method alone proves
// that an operation is cheap, authorized or free of external side effects.
const templates: Record<Realm, ReadonlySet<string>> = {
  public: new Set([
    "/api/auth/me",
    "/api/me/subscription",
    "/api/me/subscription/management",
    "/api/me/subscription/periods",
    "/api/me/notices",
    "/api/me/notices/preferences",
    "/api/me/notices/unread",
  ]),
  admin: new Set(["/api/me", "/api/users", "/api/jobs"]),
};

export function isProtectedRead(realm: Realm, method: string, template: string): boolean {
  return (method === "GET" || method === "HEAD") && templates[realm].has(template);
}

export function createReadAdmission(realm: Realm, now = () => Math.floor(performance.now())) {
  // Experimental opt-in v1 budgets. Process-local; selected reads only.
  // Source budget is deliberately broader than the verified account budget.
  const aggregate = new AdmissionBudget({rate: realm === "public" ? 1200 : 1800, windowMs:60000, burst:400,maxKeys:1});
  const sources = new AdmissionBudget({rate:600,windowMs:60000,burst:400,maxKeys:5000});
  const actors = new AdmissionBudget({rate:realm === "public"?120:300,windowMs:60000,burst:realm==="public"?30:60,maxKeys:10000});
  const handlers = new ResourceLane({active:realm==="public"?8:4,waiting:0,waitMs:1});
  const earlySeen = new WeakSet<FastifyRequest>(), actorSeen = new WeakSet<FastifyRequest>();
  const handlerSeen = new WeakSet<FastifyRequest>();
  const decisions = {
    aggregate: {admitted:0,quota:0,capacity:0},
    source: {admitted:0,quota:0,capacity:0},
    actor: {admitted:0,quota:0,capacity:0},
  };
  function record(stage: keyof typeof decisions, decision: Decision) {
    decisions[stage][decision.allowed ? "admitted" : decision.reason]++;
  }

  function deny(reply: FastifyReply, decision: Extract<Decision,{allowed:false}>): never {
    reply.header("Retry-After",String(Math.max(1,Math.ceil(decision.retryAfterMs/1000))));
    if (decision.reason === "quota") throw new AppError(429,"RATE_LIMIT_EXCEEDED");
    throw new AppError(503,"ADMISSION_CAPACITY");
  }
  async function early(req: FastifyRequest, reply: FastifyReply) {
    if(earlySeen.has(req))return;
    earlySeen.add(req);
    const at=now();
    const total=aggregate.take("all",at);
    record("aggregate",total);
    if(!total.allowed)deny(reply,total);
    const source=sources.take(resolvedSourceKey(req.ip),at);
    record("source",source);
    if(!source.allowed)deny(reply,source);
  }
  async function actor(req: FastifyRequest, reply: FastifyReply) {
    if(actorSeen.has(req))return;
    actorSeen.add(req);
    const key=verifiedActorKey(realm,req);
    if(!key)throw new AppError(401,"UNAUTHENTICATED");
    const decision=actors.take(key,now());
    record("actor",decision);
    if(!decision.allowed)deny(reply,decision);
  }
  function observe(route: RouteOptions) {
    const methods=Array.isArray(route.method)?route.method:[route.method];
    if(!methods.every(method=>isProtectedRead(realm,method,route.url)))return;
    // Generated HEAD can inherit the GET config/hooks. Never replace an
    // explicitly customized legacy policy if the route contract changes.
    if(route.config?.rateLimit!==undefined && route.config.rateLimit!==false)
      throw new Error("Protected read has a custom rate limit");
    route.config={...route.config,rateLimit:false};
    const before=route.onRequest, auth=route.preHandler;
    route.onRequest=[...(Array.isArray(before)?before:before?[before]:[]),early];
    route.preHandler=[...(Array.isArray(auth)?auth:auth?[auth]:[]),actor];
    const handler=route.handler;
    route.handler=async function(req,reply) {
      // Generated HEAD can inherit an already wrapped GET handler.
      if(handlerSeen.has(req))return handler.call(this,req,reply);
      handlerSeen.add(req);
      const result=await handlers.run(()=>handler.call(this,req,reply));
      if(!result.admitted){
        throw new AppError(503,"ADMISSION_CAPACITY",1);
      }
      return result.value;
    };
  }
  return {observe,snapshot:()=>({decisions:{aggregate:{...decisions.aggregate},source:{...decisions.source},actor:{...decisions.actor}},
    sourceKeys:sources.size,sourceLimit:sources.capacity,actorKeys:actors.size,actorLimit:actors.capacity,handlers:handlers.snapshot()})};
}

export type ReadAdmissionSnapshot = ReturnType<ReturnType<typeof createReadAdmission>["snapshot"]>;
