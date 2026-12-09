import { afterEach, describe, expect, it, vi } from "vitest";
import { readProductConfig } from "./config";
import { configureZodMessages } from "./features/auth/zod-messages";
import { config } from "zod/v4/core";
const valid = { version: 1, product: { brandName: "MZT" }, availability: { registration: true, payments: true, support: true, maintenance: false, google: false, telegram: true } };
const oldConfig = {...config()};
afterEach(()=>{vi.unstubAllGlobals(); config({customError:oldConfig.customError});});
function respond(body: unknown, status=200) {
  const fetch = vi.fn(async ()=>new Response(JSON.stringify(body),{status}));
  vi.stubGlobal("fetch",fetch);
  return fetch;
}
describe("Deferred public product validation",()=>{
  it("uses the existing strict schema and identical anonymous fetch options",async()=>{
    const fetch=respond(valid);
    const signal=new AbortController().signal;
    expect(await readProductConfig(signal)).toEqual(valid);
    expect(fetch).toHaveBeenCalledWith("/api/config",{signal,cache:"no-store",credentials:"omit"});
  });
  it("retains rolling-upgrade and HTTP failure behavior",async()=>{
    respond({},404);
    expect(await readProductConfig()).toBeNull();
    respond({},503);
    await expect(readProductConfig()).rejects.toThrow("Product configuration is unavailable");
  });
  it.each([
    {...valid,version:2},
    {...valid,unexpected:true},
    {...valid,availability:{...valid.availability,registration:"true"}},
    {...valid,product:{...valid.product,supportUrl:"http://example.com"}},
  ])("rejects malformed configuration before returning it",async body=>{
    respond(body);
    await expect(readProductConfig()).rejects.toThrow();
  });
  it("does not publish a response from an aborted request",async()=>{
    respond(valid);
    const controller=new AbortController();
    controller.abort();
    await expect(readProductConfig(controller.signal)).rejects.toThrow();
  });
  it("uses the same Zod configuration for lazy classic form schemas",async()=>{
    configureZodMessages();
    const { z } = await import("zod");
    const result=z.string().min(10).safeParse("abc");
    expect(result.success).toBe(false);
    if(!result.success)expect(result.error.issues[0]?.message).toBe("Минимум 10 символов");
    const invalid=z.email().safeParse("not-email");
    if(invalid.success)throw new Error("Invalid fixture unexpectedly passed");
    expect(invalid.error.issues[0]?.message).toBe("Введите корректный email");
  });
});
