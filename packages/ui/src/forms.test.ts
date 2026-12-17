import { describe, expect, it } from "vitest";
import { draftNavigationRequiresConfirmation, draftRevisionConflict, formDraftChanged, formLifecycle, type FormDraft } from "./forms";
import type { ExecutionState } from "./actions/core";

describe("CX-01A explicit draft comparison", () => {
  const initial: FormDraft = { name: "MZT", price: "110,00", duration: 1, active: true };
  it("detects edits and exact reversion without relying on key order or identity", () => {
    expect(formDraftChanged(initial, { ...initial })).toBe(false);
    expect(formDraftChanged(initial, { active: true, duration: 1, price: "110,00", name: "MZT" })).toBe(false);
    expect(formDraftChanged(initial, { ...initial, price: "100" })).toBe(true);
    expect(formDraftChanged(initial, { ...initial, price: "110,00" })).toBe(false);
  });
  it("distinguishes an added or removed field and typed values", () => {
    expect(formDraftChanged(initial, { ...initial, code: "" })).toBe(true);
    expect(formDraftChanged(initial, { name: "MZT", price: "110,00", duration: 1 })).toBe(true);
    expect(formDraftChanged(initial, { ...initial, duration: "1" })).toBe(true);
  });
});
describe("CX-01A form lifecycle presentation", () => {
  it.each([[false, false, false, "pristine"], [true, false, false, "dirty"], [true, true, false, "reviewing"], [true, true, true, "unavailable"]] as const)("projects draft %s, review %s, unavailable %s", (dirty, reviewing, unavailable, phase) => {
    expect(formLifecycle({ dirty, reviewing, unavailable, execution: { phase: "ready" } })).toMatchObject({ "data-form-phase": phase, "data-form-dirty": dirty });
  });
  const cases: readonly [ExecutionState, string][] = [
    [{ phase: "working" }, "pending"], [{ phase: "unknown" }, "unknown"],
    [{ phase: "rejected" }, "rejected"], [{ phase: "conflict" }, "conflict"],
    [{ phase: "preflight-failed" }, "preflight-failed"], [{ phase: "acknowledged" }, "acknowledged"],
    [{ phase: "external-waiting" }, "external-waiting"], [{ phase: "verified" }, "verified"],
  ];
  it.each(cases)("preserves supplied execution evidence %j", (execution, phase) => {
    expect(formLifecycle({ dirty: true, reviewing: true, unavailable: true, execution })).toMatchObject({
      "data-form-phase": phase, "data-form-dirty": true, "data-form-unavailable": true,
    });
  });
  it("keeps refresh failure distinct from rejection and never clears a draft from a receipt", () => {
    expect(formLifecycle({ dirty: true, execution: { phase: "acknowledged", refresh: "failed" } })).toMatchObject({
      "data-form-phase": "acknowledged", "data-form-refresh": "failed", "data-form-dirty": true,
    });
  });
});

describe("CX-01B.1 draft revision", () => {
  it.each([["1","1",false],["1","2",true],["2","1",true],["","1",true],["1","",true],["","",true]] as const)("compares %s with %s without rebasing", (baseline, observed, conflict) => {
    expect(draftRevisionConflict(baseline, observed)).toBe(conflict);
  });
  it("includes reason and schedule date in explicit draft comparison", () => {
    const baseline = { price:"100", reason:"", dueAt:"" };
    expect(formDraftChanged(baseline,{...baseline,reason:"Обновление условий"})).toBe(true);
    expect(formDraftChanged(baseline,{...baseline,dueAt:"2027-01-01T12:00"})).toBe(true);
    expect(formDraftChanged(baseline,{...baseline})).toBe(false);
  });
});

describe("CX-01B.2 navigation decision", () => {
  const from = { pathname:"/plans/one", search:"?cursor=1", hash:"" };
  it.each([
    [true,"/plans","",true], [true,"/plans/two","",true],
    [true,"/plans/one","?cursor=2",true], [true,"/plans/one","?cursor=1",false],
    [false,"/plans","",false], [true,"/login","",false],
    [true,"/invitation","",false], [true,"/login/","",false],
    [true,"/LOGIN","",false], [true,"/plans/login","",true],
    [true,"/plans/one","",true], [false,"/plans/one","?cursor=2",false],
  ] as const)("dirty=%s destination=%s%s", (dirty, pathname, search, expected) => {
    expect(draftNavigationRequiresConfirmation(dirty,from,{pathname,search})).toBe(expected);
  });
});
