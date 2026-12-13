import { expect, it, vi } from "vitest";
import { lookupFirstProfile } from "../fulfillment/panel-discovery";
import { assignmentPanel } from "./remnawave.assignment";
import { RemnawaveClient } from "./remnawave.client";
import { PANEL_USER } from "./remnawave.fixtures";

const telegramId = 123456789012;
const email = "legacy+stream@example.org";
const row = (id: number) => ({ ...PANEL_USER, telegramId, id, username: "legacy_" + id });
const page = (users: unknown[], nextCursor: string | null = null, hasMore = nextCursor !== null) =>
  ({ users, nextCursor, hasMore });

function fixture(pages: unknown[], version = "3.4.11", adoption = false) {
  const requests: string[] = [];
  const origin = "https://panel.invalid";
  const client = new RemnawaveClient({ baseUrl: origin, token: "fixture", fetchImpl: async (input, init) => {
    const url = new URL(String(input));
    requests.push(init?.method + " " + url.pathname + url.search);
    if (url.pathname === "/api/system/metadata") return Response.json({ response: { version } });
    const response = pages.shift();
    if (response instanceof Error) throw response;
    return response instanceof Response ? response : Response.json({ response });
  } });
  const panel = assignmentPanel(client, { instance: "unit", origin, linkOrigin: origin, timeoutMs: 100,
    allowAdoption: adoption, discoveryTag: adoption ? "legacy" : undefined });
  const guard = vi.fn(async () => {});
  return { requests, panel, guard };
}

it("vetoes an expired untagged profile without enabling manual adoption", async () => {
  const { panel, guard, requests } = fixture([page([{ ...row(7), status: "EXPIRED", expireAt: "2020-01-01T00:00:00Z" }])]);
  expect(panel.findUsersByContact).toBeUndefined();
  expect(await lookupFirstProfile(panel, { telegramId }, guard)).toBe("PANEL_EXISTING_PROFILE_REVIEW");
  expect(requests).toEqual(["GET /api/system/metadata", "GET /api/users/stream?telegramId=123456789012&size=2"]);
});

it("searches both contacts independently and detects different owners", async () => {
  const { panel, guard, requests } = fixture([page([row(7)]), page([{ ...row(8), telegramId: null, email }])]);
  expect(await lookupFirstProfile(panel, { telegramId, email }, guard)).toBe("PANEL_CONTACT_CONFLICT");
  expect(requests.slice(1)).toEqual(["GET /api/users/stream?telegramId=123456789012&size=2",
    "GET /api/users/stream?email=legacy%2Bstream%40example.org&size=2"]);
});

it("permits the same id in distinct searches but never binds it", async () => {
  const found = page([{ ...row(7), email }]);
  const { panel, guard, requests } = fixture([found, found]);
  expect(await lookupFirstProfile(panel, { telegramId, email }, guard)).toBe("PANEL_EXISTING_PROFILE_REVIEW");
  expect(requests).toHaveLength(3);
});

it("follows keysets for nonunique Telegram subjects", async () => {
  const { panel, guard, requests } = fixture([page([row(7), row(15)], "15"), page([row(21)])]);
  expect(await lookupFirstProfile(panel, { telegramId }, guard)).toBe("PANEL_CONTACT_CONFLICT");
  expect(requests.at(-1)).toBe("GET /api/users/stream?telegramId=123456789012&size=2&cursor=15");
});

it.each([{ email }, { telegramId }, { email, telegramId }])("never accepts wire coverage for %j", async contacts => {
  const empty = { ...page([]), evidence: { scope: "complete-exact-identity", instance: "unit",
    origin: "https://panel.invalid", field: contacts.email ? "email" : "telegramId", value: contacts.email ?? String(telegramId) } };
  const { panel, guard, requests } = fixture([empty, empty]);
  expect(await lookupFirstProfile(panel, contacts, guard)).toBe("PANEL_LOOKUP_INCOMPLETE");
  expect(requests).toHaveLength(1 + Object.keys(contacts).length);
});

it("never falls back to contains for another version", async () => {
  const { panel, guard, requests } = fixture([], "3.4.9", true);
  expect(panel.findUsersByContact).toBeDefined();
  expect(await lookupFirstProfile(panel, { email }, guard)).toBe("PANEL_LOOKUP_INCOMPLETE");
  expect(requests).toEqual(["GET /api/system/metadata"]);
});

const first = page([row(7), row(8)], "8");
it.each([
  ["duplicate", [page([row(7), row(7)])]],
  ["repeated across pages", [first, page([row(8)])]],
  ["descending", [first, page([row(5)])]],
  ["unsafe id", [page([row(2 ** 53)])]],
  ["short", [page([row(7)], "7")]],
  ["oversized", [page([row(7), row(8), row(9)])]],
  ["cursor mismatch", [{ ...first, nextCursor: "9" }]],
  ["cursor shape", [{ ...first, nextCursor: "08" }]],
  ["missing cursor", [{ ...first, nextCursor: null }]],
  ["terminal cursor", [{ ...first, hasMore: false }]],
  ["missing next page", [first, page([])]],
  ["ignored filter", [page([PANEL_USER])]],
  ["missing contact", [page([{ ...row(7), email: undefined }])]],
  ["legacy page", [{ total: 0, users: [] }]],
  ["partial", [Response.json({ response: page([]) }, { status: 206 })]],
  ["malformed", [new Response("{")]],
  ["budget", [first, page([row(9), row(10)], "10"), page([row(11), row(12)], "12")]],
] as const)("rejects %s without extra requests", async (_, pages) => {
  const { panel, guard, requests } = fixture([...pages]);
  await expect(lookupFirstProfile(panel, { telegramId }, guard)).rejects.toMatchObject({ kind: "invalid_response" });
  expect(requests).toHaveLength(1 + pages.length);
});

it.each([
  [page([{ ...row(7), email: email.toUpperCase() }]), "invalid_response"],
  [Response.json({ message: email }, { status: 403 }), "unauthorized"],
  [Response.json({ message: email }, { status: 503 }), "unavailable"],
  [new DOMException(email, "TimeoutError"), "unavailable"],
] as const)("rejects unsafe email lookup %# without retry or contact disclosure", async (response, kind) => {
  const { panel, guard, requests } = fixture([response]);
  await expect(lookupFirstProfile(panel, { email }, guard)).rejects.toMatchObject({ kind,
    message: expect.not.stringMatching(/legacy|example.org/) });
  expect(requests).toHaveLength(2);
});
