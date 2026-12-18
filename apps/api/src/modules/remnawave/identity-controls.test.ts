import { expect, it } from "vitest";
import { identityControls } from "../../../scripts/identity-controls";
import { RemnawaveClient } from "./remnawave.client";
import { PANEL_USER } from "./remnawave.fixtures";
import { USER_STATUSES } from "./remnawave.schemas";

it.each([
  ["ok", "CONTROLS_MATCH_ONLY"], ["denied", "AUTH_DENIED_stream"],
  ["missing", "LOOKUP_INCOMPLETE"], ["cursor", "LOOKUP_INCOMPLETE_stream"],
  ["version", "CONTRACT_UNCONFIRMED"], ["proxy", "LOOKUP_INCOMPLETE_negative-control"],
] as const)("checks synthetic profiles over the GET transport (%s)", async (scenario, expected) => {
  const users = USER_STATUSES.map((status, i) => ({ ...PANEL_USER, status, id: i + 1,
    username: "rpi03_" + status.toLowerCase(), telegramId: 9000000000001,
    email: (i === 3 ? "Rpi03" : "rpi03") + "@example.invalid" }));
  const requests: string[] = [];
  const client = new RemnawaveClient({ baseUrl: "https://panel.invalid", token: "test", strictErrors: true,
    readRetries: 0, fetchImpl: async (input, init) => {
      requests.push(String(init?.method));
      const { pathname, searchParams: q } = new URL(String(input));
      if (pathname.endsWith("/metadata"))
        return Response.json({ response: { version: scenario === "version" ? "3.4.10" : "3.4.11" } });
      if (pathname.endsWith("/stream")) {
        if (scenario === "denied") return new Response("sensitive", { status: 403 });
        const rows = users.filter(u => u.id > Number(q.get("cursor")) &&
          (q.get("email") === u.email || q.get("telegramId") === String(u.telegramId)));
        const hasMore = scenario !== "missing" && rows.length > 2;
        return Response.json({ response: { users: rows.slice(0, 2), hasMore,
          nextCursor: hasMore ? scenario === "cursor" ? "0" : String(rows[1]!.id) : null } });
      }
      const user = users.find(u => pathname.endsWith("/" + u.username) || pathname.endsWith("/" + u.id));
      return user ? Response.json({ response: user }) :
        Response.json({ errorCode: scenario === "proxy" ? "X000" : "A063" }, { status: 404 });
    } });
  expect(await identityControls(client)).toBe(expected);
  expect(new Set(requests)).toEqual(new Set(["GET"]));
  if (scenario === "ok") expect(requests).toHaveLength(15);
});
