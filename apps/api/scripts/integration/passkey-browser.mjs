import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { launchChromium } from "../../../../scripts/smoke-chromium.mjs";

async function exercise({ base, proof, factor }) {
  async function post(path, body) {
    const response = await fetch(path, { method: "POST", headers: body && { "Content-Type": "application/json" },
      body: body && JSON.stringify(body) });
    if (response.status === 204) return null;
    const result = await response.json();
    if (!response.ok) throw new Error(path + " → " + response.status + " " + result.error?.code + " " + (result.error?.issues?.map(issue => issue.path).join(",") ?? ""));
    return result;
  }

  const first = factor ? proof : await post("/api/auth/oauth/reauth", proof);
  const enrollment = await post(base + "/register/options", factor ? first : { confirmationId: first.confirmationId });
  const key = await navigator.credentials.create({ publicKey: PublicKeyCredential.parseCreationOptionsFromJSON(enrollment.options) });
  await post(base + "/register/finish", { flowId: enrollment.flowId, label: "Chromium CTAP2", response: key.toJSON() });
  await post("/api/auth/logout");
  const checkMe = () => fetch(factor ? "/api/me" : "/api/auth/me", { cache: "no-store" });
  if ((await checkMe()).status !== 401) throw new Error("Logout did not clear the initial session");

  const login = await post(base + "/login/options");
  const assertion = await navigator.credentials.get({ publicKey: PublicKeyCredential.parseRequestOptionsFromJSON(login.options) });
  const signed = assertion.toJSON();
  const finished = await post(base + "/login/finish", { flowId: login.flowId, response: signed }).catch(error => {
    throw new Error(error.message + " · COSE alg " + key.response.getPublicKeyAlgorithm() +
      " · signature length " + signed.response.signature.length);
  });
  if (factor) {
    if (finished.step !== "verify_2fa" || (await checkMe()).status !== 401) throw new Error("Staff sign-in skipped TOTP");
    await post("/api/auth/2fa/verify", { stageToken: finished.stageToken, recoveryCode: factor });
  }
  const session = await checkMe();
  if (!session.ok) throw new Error("No session issued");
  if (!factor && (await session.json()).loginMethod !== "passkey") throw new Error("Customer session did not record PASSKEY");
  return true;
}

export async function verifyPasskeyInChromium(origin, cookie, scenario) {
  const profile = await mkdtemp(join(tmpdir(), "mzt-passkey-chromium-"));
  let browser;
  try {
    browser = await launchChromium(profile);
    const { ws } = browser;
    let nextId = 0;
    const calls = new Map();
    ws.addEventListener("message", event => {
      const response = JSON.parse(event.data);
      calls.get(response.id)?.(response);
      calls.delete(response.id);
    });
    function send(method, params) {
      return new Promise((resolve, reject) => {
        const id = ++nextId;
        const timer = setTimeout(() => {
          calls.delete(id);
          reject(new Error("Chromium command timed out: " + method));
        }, 10_000);
        calls.set(id, response => {
          clearTimeout(timer);
          if (response.error) reject(new Error("Chromium command failed: " + method));
          else resolve(response.result);
        });
        ws.send(JSON.stringify({ id, method, params }));
      });
    }
    await send("Network.enable");
    const page = origin + "/api/health";
    const { success } = await send("Network.setCookie", { ...cookie, url: origin, httpOnly: true, path: "/" });
    assert.equal(success, true);
    await send("WebAuthn.enable");
    await send("WebAuthn.addVirtualAuthenticator", { options: {
      protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true,
      automaticPresenceSimulation: true, isUserVerified: true,
    } });
    await send("Page.navigate", { url: page });
    const expression = `location.href === ${JSON.stringify(page)} && document.readyState === "complete"`;
    for (let i = 0; i < 100; i++) {
      if ((await send("Runtime.evaluate", { expression, returnByValue: true })).result.value) break;
      if (i === 99) throw new Error("Chromium never reached the passkey origin");
      await new Promise(resolve => setTimeout(resolve, 40));
    }
    const response = await send("Runtime.evaluate", { expression: `(${exercise})(${JSON.stringify(scenario)})`, awaitPromise: true, returnByValue: true });
    const message = response.exceptionDetails?.exception?.description?.split("\n")[0];
    assert.equal(response.result.value, true, message ?? "Passkey browser round trip failed");
  } finally {
    browser?.ws.close();
    await browser?.close();
    await rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 });
  }
}
