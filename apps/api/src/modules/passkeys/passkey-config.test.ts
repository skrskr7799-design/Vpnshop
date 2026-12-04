import { expect, it } from "vitest";
import { configuredPasskeyRealm, passkeyConfigurationIsValid } from "./passkey-config";

const valid = {
  NODE_ENV: "production", WEB_ORIGIN: "https://shop.example.org", ADMIN_ORIGIN: "https://admin.example.org",
  PASSKEY_CUSTOMER_ENABLED: true, PASSKEY_STAFF_ENABLED: true,
};

it("derives exact RP IDs for distinct enabled realms and rejects ambiguous origins", () => {
  expect(configuredPasskeyRealm(valid, "CUSTOMER")).toEqual({ realm: "CUSTOMER", rpId: "shop.example.org", origin: valid.WEB_ORIGIN });
  expect(configuredPasskeyRealm(valid, "STAFF")?.rpId).toBe("admin.example.org");
  for (const alternate of ["https://shop.example.org:444", "https://admin.shop.example.org", "http://localhost:5174",
    "https://admin.example.org/path", "https://admin.example.org/", "https://127.0.0.1", "https://bad.example.org."]) {
    expect(passkeyConfigurationIsValid({ ...valid, ADMIN_ORIGIN: alternate })).toBe(false);
  }
});

it("preserves disabled deployments and isolates localhost fixtures", () => {
  expect(passkeyConfigurationIsValid({ ...valid, PASSKEY_CUSTOMER_ENABLED: false, PASSKEY_STAFF_ENABLED: false,
    WEB_ORIGIN: "http://localhost:5173", ADMIN_ORIGIN: "http://localhost:5174" })).toBe(true);
  const fixture = { ...valid, NODE_ENV: "test", WEB_ORIGIN: "http://localhost:5173", ADMIN_ORIGIN: "http://localhost:5174",
    PASSKEY_STAFF_ENABLED: false };
  expect(configuredPasskeyRealm(fixture, "CUSTOMER")?.rpId).toBe("localhost");
  expect(configuredPasskeyRealm(fixture, "STAFF")).toBeNull();
  expect(passkeyConfigurationIsValid({ ...fixture, PASSKEY_STAFF_ENABLED: true })).toBe(false);
});
