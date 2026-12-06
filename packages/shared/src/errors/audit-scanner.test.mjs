import { describe, expect, it } from "vitest";
import { scanErrorSites, registryCodes, compareCoverage } from "./audit-scanner.mjs";

describe("error source inventory", () => {
  it("extracts actual AST sites, multiline constructors, branches and envelopes without matching comments", () => {
    const source = '// new AppError(400, "COMMENT")\n' +
      'throw new AppError(\n409, flag ? "CONFLICT" : "BUSY");\n' +
      'reply.send({ error: { code: err.code ?? "BAD_REQUEST" } });\n' +
      'toWeb(reply, path, {error: "OAUTH_FAILED"});\n' +
      'throw new ApiError(409, "RETRY_REQUIRED");\n' +
      'throw new AppError(401, result);\n' +
      'const schema = { error: z.string() };';
    const sites = scanErrorSites("api.ts", source);
    expect(sites.map(x => x.code)).toEqual(["CONFLICT", "BUSY", null, "BAD_REQUEST", "OAUTH_FAILED", "RETRY_REQUIRED", null]);
    expect(sites[0].line).toBe(2);
    expect(sites[4].kind).toBe("oauth-redirect");
  });
  it("reads literal registry keys through satisfies/as const and rejects duplicate or computed keys", () => {
    expect(registryCodes("auth.ts", 'export const authErrors = { CODE: {}, "OTHER": {} } as const satisfies ErrorRegistry;', "authErrors")).toEqual(["CODE","OTHER"]);
    expect(() => registryCodes("auth.ts", "const authErrors = { CODE: {}, CODE: {} }", "authErrors")).toThrow("Duplicate");
    expect(() => registryCodes("auth.ts", "const authErrors = { [key]: {} }", "authErrors")).toThrow("Non-literal");
  });
  it("reports inherited gaps separately, guards new ones, and detects removed definitions", () => {
    const prior = scanErrorSites("a.ts", 'new AppError(400,"OLD"); new AppError(400,"KNOWN");');
    const next = scanErrorSites("a.ts", '\nnew AppError(400,"OLD"); new AppError(400,"KNOWN"); new AppError(409,"NEW"); new AppError(400,code);');
    const result = compareCoverage(next, prior, new Set(), new Set(["KNOWN"]));
    expect(result.gaps.map(x => x.code)).toEqual(["OLD","KNOWN","NEW"]);
    expect(result.newGaps.map(x => x.code)).toEqual(["KNOWN","NEW"]);
    expect(result.dynamic).toHaveLength(1);
    expect(compareCoverage(next, prior, new Set(["OLD","KNOWN","NEW"])).newGaps).toEqual([]);
  });
});
