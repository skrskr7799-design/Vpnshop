import { isIP } from "node:net";
import { z } from "zod";

export const passkeySettings = {
  PASSKEY_CUSTOMER_ENABLED: z.enum(["true", "false"]).default("false").transform(value => value === "true"),
  PASSKEY_STAFF_ENABLED: z.enum(["true", "false"]).default("false").transform(value => value === "true"),
};

type PasskeyConfig = {
  NODE_ENV: string;
  WEB_ORIGIN: string;
  ADMIN_ORIGIN: string;
  PASSKEY_CUSTOMER_ENABLED: boolean;
  PASSKEY_STAFF_ENABLED: boolean;
};

function relyingParty(origin: string, development: boolean) {
  try {
    const url = new URL(origin);
    const rpId = url.hostname;
    if (url.origin !== origin) return null;
    if (development && origin === url.origin && rpId === "localhost" && url.protocol === "http:") return { origin, rpId };
    if (url.protocol !== "https:" || isIP(rpId) || !rpId.includes(".") ||
        !/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(rpId)) return null;
    return { origin, rpId };
  } catch {
    return null;
  }
}

// The admin process receives the two trusted origins, never the public login switch.
// Managing existing keys must not enable login or registration.
export function customerManagementRp(config: PasskeyConfig) {
  const customer = relyingParty(config.WEB_ORIGIN, config.NODE_ENV !== "production");
  const staff = relyingParty(config.ADMIN_ORIGIN, config.NODE_ENV !== "production");
  return customer && staff && isolated(customer.rpId, staff.rpId) ? customer.rpId : null;
}

function isolated(customer: string, staff: string) {
  return customer !== staff && !customer.endsWith("." + staff) && !staff.endsWith("." + customer);
}

export function passkeyConfigurationIsValid(config: PasskeyConfig) {
  if (!config.PASSKEY_CUSTOMER_ENABLED && !config.PASSKEY_STAFF_ENABLED) return true;
  const development = config.NODE_ENV !== "production";
  const customer = relyingParty(config.WEB_ORIGIN, development);
  const staff = relyingParty(config.ADMIN_ORIGIN, development);
  if ((config.PASSKEY_CUSTOMER_ENABLED && !customer) || (config.PASSKEY_STAFF_ENABLED && !staff)) return false;
  if (!customer || !staff) return development;
  // Localhost fixtures run one realm at a time; ports are not RP boundaries.
  if (development && customer.rpId === "localhost" && staff.rpId === "localhost") {
    return !(config.PASSKEY_CUSTOMER_ENABLED && config.PASSKEY_STAFF_ENABLED);
  }
  return isolated(customer.rpId, staff.rpId);
}

export function configuredPasskeyRealm(config: PasskeyConfig, realm: "CUSTOMER" | "STAFF") {
  const customer = realm === "CUSTOMER";
  if (!(customer ? config.PASSKEY_CUSTOMER_ENABLED : config.PASSKEY_STAFF_ENABLED) ||
      !passkeyConfigurationIsValid(config)) return null;
  const party = relyingParty(customer ? config.WEB_ORIGIN : config.ADMIN_ORIGIN, config.NODE_ENV !== "production");
  return party && { realm, ...party };
}
