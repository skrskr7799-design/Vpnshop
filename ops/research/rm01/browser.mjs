// Optional preload for the two existing local synthetic smoke tests only.
// No headers, IPs, raw paths, query arguments, bodies, account or session identifiers.
import { Server } from "node:http";
import assert from "node:assert/strict";
assert.match(process.argv[1], /\/apps\/(web\/scripts\/account|admin\/scripts\/admin)-browser-smoke\.mjs$/);
const known = new Set([
  "/account", "/account/subscription", "/account/connect", "/account/security", "/account/orders",
  "/login", "/", "/users", "/dashboard", "/orders", "/payments", "/support",
  "/api/auth/me", "/api/auth/sessions", "/api/auth/oauth/identities", "/api/auth/refresh",
  "/api/config", "/api/plans", "/api/orders", "/api/me", "/api/me/subscription", "/api/me/subscription/devices",
  "/api/me/notices/unread", "/api/me/support/cases", "/api/dashboard", "/api/notifications",
  "/api/users", "/api/subscriptions", "/api/operations/status", "/api/operations/inventory",
]);
const emit = Server.prototype.emit;
Server.prototype.emit = function (event, ...args) {
  if (event === "request") {
    const [request] = args;
    const path = request.url.split("?")[0];
    if (request.headers["sec-fetch-dest"] === "document" || path.startsWith("/api/")) {
      const kind = request.headers["sec-fetch-dest"] === "document" ? "page" : request.method === "GET" ? "get" : "other";
      console.log("RM04", Math.round(performance.now()), kind, known.has(path) ? path : "unclassified");
    }
  }
  return emit.call(this, event, ...args);
};
