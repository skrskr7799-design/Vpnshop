import { expect, it, vi } from "vitest";
import { resetDatabase } from "../../test/db";
import { prisma } from "../../lib/prisma";
import { as, buildTestAdminApp, createEnrolledAdmin } from "./admin.test-helpers";

it("guards all operations data, including cached series, with current owner authority", async () => {
  await resetDatabase();
  const app = await buildTestAdminApp();
  const base = "/api/operations/metrics/";
  const history = "history?metric=jobs_ready&period=86400";
  const mock = vi.fn(async (url: string, init: RequestInit) => {
    const params = init.body as URLSearchParams;
    const at = Math.floor(Date.now() / 1000);
    const range = url.endsWith("query_range");
    const result = range
      ? [{ metric: { email: "secret@example.test" }, values: [[Number(params.get("start")), "0"]] }]
      : Object.entries({
          "at_postgres-operations": at,
          "up_postgres-operations": 1,
          regular_success: at,
          slow_success: at - 100,
          slow_up: 0,
          database_bytes: 1,
          regular_up: 1,
          jobs_ready: 0,
          ready_lag_seconds: -1,
        }).map(([oc, v]) => ({ metric: { oc }, value: [at, String(v)] }));
    return Response.json({ status: "success", data: { resultType: range ? "matrix" : "vector", result } });
  });
  try {
    const owner = await createEnrolledAdmin("metrics@example.com", "OWNER");
    const { get } = as(app, owner.sessionToken);
    vi.stubGlobal("fetch", mock);
    vi.stubEnv("OPERATIONS_MONITORING", "false");
    expect((await get(base + history)).json()).toEqual({ status: "disabled", points: [] });
    vi.stubEnv("OPERATIONS_MONITORING", "true");
    for (const suffix of ["capabilities", "snapshot", "pulse", "tiles", history]) {
      expect((await app.inject({ method: "GET", url: base + suffix })).statusCode).toBe(401);
      for (const role of ["ADMIN", "SUPPORT"] as const) {
        const staff = await createEnrolledAdmin(role + suffix.slice(0, 3) + "@example.com", role);
        expect((await as(app, staff.sessionToken).get(base + suffix)).statusCode).toBe(403);
      }
    }
    for (const suffix of [
      "snapshot?query=up",
      "snapshot?url=https://example.com",
      history + "&points=800",
      history + "&dimension=x",
      history.replace("86400", "86401"),
      history.replace("jobs_ready", "up%7B%7D"),
      history.replace("jobs_ready", "constructor"),
    ])
      expect((await get(base + suffix)).statusCode).toBe(400);
    expect(mock).not.toHaveBeenCalled();
    const caps = await get(base + "capabilities");
    expect(caps.statusCode).toBe(200);
    expect(caps.body).not.toContain("expression");
    const snap = await get(base + "snapshot");
    expect(snap.json().values).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "database_bytes", status: "stale", value: null }),
        expect.objectContaining({ id: "jobs_ready", value: 0, status: "available" }),
        expect.objectContaining({ id: "ready_lag_seconds", value: null, status: "unknown" }),
      ]),
    );
    const data = await Promise.all([get(base + history), get(base + history)]);
    for (const res of data) {
      expect(res.body).not.toContain("secret");
      expect(res.json().points.length).toBeLessThanOrEqual(720);
      expect(res.json().points.slice(0, 2)).toEqual([0, null]);
    }
    expect(mock.mock.calls.map(([url]) => url)).toEqual([
      "http://prometheus:9090/api/v1/query",
      "http://prometheus:9090/api/v1/query_range",
    ]);
    mock.mockRejectedValueOnce(new Error("private detail"));
    const outage = await get(base + history.replace("jobs_ready", "jobs_delayed"));
    expect(outage.json()).toEqual({ status: "unavailable", points: [] });
    await prisma.user.update({ where: { id: owner.userId }, data: { role: "ADMIN" } });
    expect([401, 403]).toContain((await get(base + history)).statusCode);
    await prisma.adminSession.updateMany({ data: { revokedAt: new Date() } });
    expect((await get(base + "snapshot")).statusCode).toBe(401);
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    await app.close();
  }
}, 60000);
