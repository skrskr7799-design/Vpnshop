import { describe, expect, it } from "vitest";
import { actionVariant, executionPresentation, type ActionPriority, type ExecutionPhase } from "./core";
describe("MZT action appearance", () => {
  for (const priority of ["primary","secondary","quiet"] as ActionPriority[]) {
    it("preserves ordinary priority: " + priority, () => {
      expect(actionVariant(priority)).toBe(priority);
      expect(actionVariant(priority,"ordinary")).toBe(priority);
    });
    it("keeps consequential actions visually distinct: " + priority, () => {
      expect(actionVariant(priority,"attention")).toBe("attention");
      expect(actionVariant(priority,"critical")).toBe("danger");
    });
  }
});

describe("MZT execution presentation",()=>{
  it("distinguishes local acknowledgement, external wait and verified completion",()=>{
    expect(executionPresentation({phase:"acknowledged"}).tone).toBe("neutral");
    expect(executionPresentation({phase:"external-waiting"}).tone).toBe("waiting");
    expect(executionPresentation({phase:"verified"}).tone).toBe("success");
  });
  it("never turns unknown or a failed preflight into a confirmed rejection",()=>{
    expect(executionPresentation({phase:"unknown"}).tone).toBe("waiting");
    expect(executionPresentation({phase:"preflight-failed"}).description).toContain("ещё не отправлена");
    expect(executionPresentation({phase:"rejected"}).tone).toBe("danger");
    expect(executionPresentation({phase:"conflict"}).tone).toBe("attention");
  });
  it.each(["acknowledged","external-waiting","verified"] as const)("keeps %s evidence on refresh failure",phase=>{
    const original=executionPresentation({phase});
    const updated=executionPresentation({phase,refresh:"failed"});
    expect(updated.title).toBe(original.title);
    expect(updated.tone).toBe(original.tone);
    expect(updated.refreshWarning?.tone).toBe("attention");
    expect(updated.refreshWarning?.description).toContain("не создавая повторную команду");
  });
  it("covers every declared phase without supplying retry or authorization behavior",()=>{
    const phases: ExecutionPhase[]=["ready","working","preflight-failed","acknowledged","external-waiting","unknown","rejected","conflict","verified"];
    for(const phase of phases) {
      const presentation=executionPresentation({phase});
      expect(presentation.title.length).toBeGreaterThan(0);
      expect(presentation.description.length).toBeGreaterThan(0);
      expect(Object.keys(presentation).sort()).toEqual(["description","title","tone"]);
    }
  });
});
