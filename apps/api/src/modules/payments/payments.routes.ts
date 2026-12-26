import { checkoutKeySchema, createPaymentSchema, orderParamsSchema, paymentParamsSchema } from "@vpn/shared";
import type { FastifyInstance } from "fastify";
import { env } from "../../config/env";
import { AppError } from "../../lib/errors";
import { prisma } from "../../lib/prisma";
import { attemptResult, createAttempt } from "./attempts";
import { acceptWebhook, saveWebhook } from "./inbox";
import { ProviderRegistry,type CheckoutSource } from "./registry";
import { invoke } from "./contract";
import { merchantAccount } from "./store";

// Only an explicitly injected fixture can exercise the payment HTTP routes in COM-02.
export function paymentFixture(adapter?: CheckoutSource) {
  if (adapter && (env.NODE_ENV !== "test" || (!(adapter instanceof ProviderRegistry) &&
      (adapter.account.environment !== "MOCK" || adapter.account.provider !== "PLATEGA")))) throw new Error("Only isolated payment fixtures are enabled");
  return adapter;
}

export function paymentOwnerRoutes(app: FastifyInstance, adapter?: CheckoutSource, restriction?: () => string | undefined) {
  app.post("/orders/:id/payments", { config: { rateLimit: { max: 12, timeWindow: "1 minute" } } }, async (req, reply) => {
    const { id } = orderParamsSchema.parse(req.params);
    const { channel } = createPaymentSchema.parse(req.body);
    const key = checkoutKeySchema.parse(req.headers["idempotency-key"]);
    const attempt = await createAttempt(adapter, req.auth!.userId, id, channel, key, restriction, true);
    const pending = ["SUBMITTING", "UNKNOWN"].includes(attempt.status);
    return reply.code(pending ? 202 : 201).send(await attemptResult(attempt, req.auth!.userId, adapter));
  });

  app.get("/orders/:id/payments/:paymentId", async req => {
    const { id, paymentId } = paymentParamsSchema.parse(req.params);
    const payment = await prisma.payment.findFirst({ where: {
      id: paymentId, orderId: id, order: { userId: req.auth!.userId }, accountId: { not: null },
    } });
    if (!payment) throw new AppError(404, "NOT_FOUND");
    return attemptResult(payment, req.auth!.userId, adapter);
  });
}

export function paymentWebhookRoutes(app: FastifyInstance, adapter?: CheckoutSource) {
  app.post<{ Params: { account: string } }>("/webhooks/platega/:account", {
    bodyLimit: 16_384, config: { rateLimit: { max: 120, timeWindow: "1 minute" } },
  }, async (req, reply) => {
    if (!adapter || adapter instanceof ProviderRegistry || req.params.account !== adapter.account.merchant) throw new AppError(404, "NOT_FOUND");
    const { eventKey, observation } = adapter.verifyWebhook(req.headers, req.body);
    await acceptWebhook(await merchantAccount(adapter), eventKey, observation);
    return reply.code(200).send({ accepted: true });
  });

  if (!(adapter instanceof ProviderRegistry)) return;
  app.register(async ingress => {
    ingress.removeContentTypeParser("application/json");
    ingress.addContentTypeParser("application/json",{parseAs:"buffer",bodyLimit:16384},(_req,body,done)=>done(null,body));
    ingress.post<{Params:{id:string;revision:string};Body:Buffer}>("/webhooks/financial/:id/:revision",{
      bodyLimit:16384,config:{rateLimit:{max:120,timeWindow:"1 minute"}},
    },async(req,reply)=>{
      const {id,revision}=req.params;
      if (!/^[1-9]\d{0,8}$/.test(revision) || id.length>64 || !Buffer.isBuffer(req.body)) throw new AppError(404,"NOT_FOUND");
      await prisma.$transaction(async db=>{
        // verifyIncoming is bounded local verification. Rotation and ACK cannot race.
        const {context,provider,account}=await adapter.authenticateRevision(db,id,Number(revision));
        const event=await invoke(provider,context,"verifyIncoming",{headers:req.headers,bytes:req.body});
        if (!/^[A-Za-z0-9._:-]{1,128}$/.test(event.eventKey)) throw new AppError(401,"UNVERIFIED_EVENT");
        await saveWebhook(db,account,event.eventKey,event.observation,context.revision);
      },{isolationLevel:"ReadCommitted"});
      return reply.code(200).send({accepted:true});
    });
  });
}
