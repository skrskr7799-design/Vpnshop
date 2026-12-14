import { AsyncLocalStorage } from "node:async_hooks";
import { PrismaClient } from "@prisma/client";
import type { FastifyInstance, InjectOptions } from "fastify";

export const passkeyDatabaseScope = new AsyncLocalStorage<PrismaClient>();

export function passkeyTestDatabase() {
  const suite = new URL(process.env.TEST_DATABASE_URL ?? "");
  const url = new URL(process.env.TEST_PASSKEY_DATABASE_URL ?? "");
  if (url.protocol !== "postgresql:" || url.hostname !== "127.0.0.1" || !url.port || url.port !== suite.port ||
      url.username !== "vpnshop_migrator" || url.pathname !== "/vpnshop_passkeys" || url.search || url.hash) {
    throw new Error("Passkey tests require the disposable production-grants fixture");
  }

  function client(role: "mzt_public" | "mzt_admin" | "vpnshop_migrator") {
    const connection = new URL(url);
    connection.username = role;
    return new PrismaClient({ datasourceUrl: connection.href, log: [{ emit: "event", level: "query" }] });
  }
  const owner = client("vpnshop_migrator");
  const customer = client("mzt_public");
  const staff = client("mzt_admin");
  const bound = new WeakMap<FastifyInstance, PrismaClient>();
  function bind(app: FastifyInstance, db: PrismaClient) {
    const existing = bound.get(app);
    if (existing && existing !== db) throw new Error("Passkey test server was already bound to another realm");
    if (!existing) {
      app.addHook("onRequest", (_request, _reply, done) => passkeyDatabaseScope.run(db, done));
      bound.set(app, db);
    }
  }
  function inject(db: PrismaClient, app: FastifyInstance, options: InjectOptions) {
    bind(app, db);
    return app.inject(options);
  }
  return { owner, customer, staff, inject, bind };
}
