import { readSecret } from "../src/config/secrets";
import { RemnawaveClient } from "../src/modules/remnawave/remnawave.client";
import { identityControls } from "./identity-controls";

let result = "CONFIG_INVALID";
try {
  const baseUrl = process.env.REMNAWAVE_STAGING_ORIGIN;
  const token = readSecret("REMNAWAVE_STAGING_TOKEN");
  if (token && baseUrl && new URL(baseUrl).origin === baseUrl && /^https?:/.test(baseUrl)) {
    result = await identityControls(new RemnawaveClient({
      baseUrl, token, apiKey: readSecret("REMNAWAVE_STAGING_API_KEY"),
      trustedProxyHeaders: process.env.REMNAWAVE_TRUSTED_PROXY_HEADERS === "true",
      strictErrors: true, timeoutMs: 5000, readRetries: 0,
    }));
  }
} catch { /* Never print environment, URL, contacts or response data. */ }
console.log(result);
process.exitCode = result === "CONTROLS_MATCH_ONLY" ? 0 : 1;
