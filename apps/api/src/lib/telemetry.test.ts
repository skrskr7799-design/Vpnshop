import { PassThrough } from "node:stream";
import Fastify from "fastify";
import { expect, it } from "vitest";
import { registerErrorHandler } from "./error-handler";
import { addHttpTelemetry, observeOAuthCallback, serviceLogger, telemetryRequestId } from "./telemetry";

it("emits only route-template telemetry even for handler errors and supplied credentials", async () => {
  const stream = new PassThrough();
  let logs = "";
  stream.on("data", chunk => { logs += chunk.toString(); });
  const app = Fastify({ logger: { ...serviceLogger("synthetic"), stream, level: "info" },
    disableRequestLogging: true, genReqId: telemetryRequestId });
  registerErrorHandler(app);
  const scrape = addHttpTelemetry(app);
  const marker = "MZT-TEST-PRIVATE-MARKER";
  app.post("/webhooks/:channel", async () => { throw new Error(marker); });
  try {
    const result = await app.inject({ method: "POST", url: "/webhooks/" + marker + "?code=" + marker,
      headers: { authorization: "Bearer " + marker, cookie: "secret=" + marker, "x-request-id": marker },
      payload: { password: marker, payload: marker, subscriptionUrl: marker },
    });
    expect(result.statusCode).toBe(500);
    expect(logs).not.toContain(marker);
    expect(scrape()).not.toContain(marker);
    expect(scrape()).toContain('mzt_http_requests_total{route="/webhooks/:channel",method="POST",result="5xx"} 1');
    expect(scrape()).toContain("mzt_webhook_persistence_failures_total 1");
    expect(logs).toContain('"timestamp":');
  } finally { await app.close(); stream.end(); }
});

it("records a bounded OAuth observation even when callbacks carry sensitive URL data", async () => {
  const stream = new PassThrough();
  let logs = "";
  stream.on("data", chunk => { logs += chunk.toString(); });
  const app = Fastify({ logger: { ...serviceLogger("synthetic"), stream, level: "info" },
    disableRequestLogging: true, genReqId: telemetryRequestId });
  app.get("/callback", async (req, reply) => {
    observeOAuthCallback(req, "telegram", "link", "local_completion", "success");
    return reply.redirect("/account/security");
  });
  try {
    const marker = "fixture-oauth-authorization-code";
    const reply = await app.inject({ url: "/callback?code=" + marker,
      headers: { cookie: "marker=" + marker, authorization: "Bearer " + marker } });
    expect(reply.statusCode).toBe(302);
    expect(logs).not.toContain(marker);
    expect(JSON.parse(logs.trim())).toMatchObject({
      msg: "oauth_callback_observation", provider: "telegram", mode: "link",
      checkpoint: "local_completion", result: "success", requestId: expect.stringMatching(/^[a-f0-9-]{36}$/),
    });
  } finally { await app.close(); stream.end(); }
});

it("counts all HTTP 429 and 503 separately without changing legacy 4xx/5xx metrics",async()=>{
  const app=Fastify({logger:false});
  const scrape=addHttpTelemetry(app);
  app.get("/quota",async(_req,reply)=>reply.code(429).send({}));
  app.get("/busy",async(_req,reply)=>reply.code(503).send({}));
  app.get("/invalid",async(_req,reply)=>reply.code(400).send({}));
  try{
    for(const url of ["/quota","/quota","/busy","/invalid"])await app.inject({url});
    const output=scrape();
    expect(output).toContain('mzt_http_selected_status_total{status="429"} 2');
    expect(output).toContain('mzt_http_selected_status_total{status="503"} 1');
    expect(output).toContain('mzt_http_requests_total{route="/quota",method="GET",result="4xx"} 2');
    expect(output).toContain('mzt_http_requests_total{route="/busy",method="GET",result="5xx"} 1');
    expect(scrape()).toBe(output);
  }finally{await app.close();}
});
