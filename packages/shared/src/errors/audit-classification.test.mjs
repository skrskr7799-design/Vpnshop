import { describe, expect, it } from "vitest";
import { classifyAudit } from "./audit-classification.mjs";
describe("reviewed error audit exceptions", () => {
  it("does not exclude a CLI code in an unrelated public route", () => {
    const site = {path:"apps/api/src/admin-local.ts",kind:"AppError",code:"LOCAL_ADMIN_ONLY"};
    const result = classifyAudit([site,{...site,path:"apps/api/src/routes.ts"}],[]);
    expect(result.excluded).toHaveLength(1);
    expect(result.unclassified).toHaveLength(1);
  });
  it("reports additional dynamic sites beyond reviewed counts", () => {
    const site = {path:"apps/web/src/api/client.ts",kind:"ApiError",code:null};
    expect(classifyAudit([], [site,{...site,line:99}]).unclassifiedDynamic).toHaveLength(1);
  });
});
