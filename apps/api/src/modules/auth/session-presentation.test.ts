import { describe, expect, it } from "vitest";
import { sessionClient, sessionNetwork } from "./session-presentation";

describe("session display metadata", () => {
  it.each([
    ["203.0.113.168", "203.0.113.0/24"],
    ["2001:DB8:1234:5678::abcd", "2001:db8:1234::/48"],
    ["::ffff:198.51.100.73", "198.51.100.0/24"],
    ["fe80::10%eth0", null],
    ["203.0.113.168, 192.0.2.1", null],
    ["203.0.113.168:4321", null],
    [null, null],
  ])("minimizes the stored IP %s", (ip, prefix) => {
    expect(sessionNetwork(ip, "login")).toEqual({ prefix, source: "login", approximateCity: null });
  });

  it("uses fixed labels, recognizes mobile aliases, and degrades when information is missing", () => {
    expect(sessionClient("Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) FxiOS/130.0 Mobile/15E148 Safari/605.1.15"))
      .toEqual({ deviceType: "tablet", browser: "Firefox", os: "iOS" });
    expect(sessionClient("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/128.0.0.0 Safari/537.36 Edg/128.0.0.0"))
      .toEqual({ deviceType: "desktop", browser: "Edge", os: "Windows" });
    expect(sessionClient(null)).toEqual({ deviceType: null, browser: null, os: null });
    expect(sessionClient("unrecognized-ua <custom>")).toEqual(sessionClient(null));
  });
});
