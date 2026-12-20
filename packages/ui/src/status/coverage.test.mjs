import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { staffEnrollment, identityUsability } from "./registry/security";
import { panelAdoption } from "./registry/inventory";
import { metricAttention } from "./registry/services";
import { lookupStatus } from "./core";
const root = new URL("../../../../", import.meta.url);
function sources(directory) {
  const base = new URL(directory + "/", root);
  return readdirSync(base, { recursive: true }).filter(name => name.endsWith(".tsx") && !name.endsWith(".test.tsx")).map(name => ({ name: directory + "/" + name, content: readFileSync(new URL(name, base), "utf8") }));
}
describe("status adoption regression guard", () => {
  it("does not reintroduce legacy status renderers into storefront or admin pages", () => {
    const violations = [...sources("apps/web/src"), ...sources("apps/admin/src")].filter(({content}) => /<\s*(StatusIndicator|ObservationStatus|SupportStatusSymbol|SupportPrioritySymbol)\b/.test(content)).map(({name}) => name);
    expect(violations).toEqual([]);
  });
  it("covers the actual staff and adoption API codes, not a fixture alias", () => {
    expect(Object.keys(staffEnrollment).sort()).toEqual(["ENROLLED", "PENDING", "REVIEW"]);
    expect(Object.keys(panelAdoption).sort()).toEqual(["ADOPTED", "QUEUED", "REJECTED", "REVIEW"]);
    expect(lookupStatus(panelAdoption, "REJECTED", "admin")).toMatchObject({known:true,tone:"neutral",label:"Отклонён"});
    expect(lookupStatus(staffEnrollment, "CONFIRMED").known).toBe(false);
    expect(lookupStatus(identityUsability, "UNUSABLE").tone).toBe("attention");
    expect(lookupStatus(metricAttention, "INTERVENTION").tone).toBe("danger");
  });
});
