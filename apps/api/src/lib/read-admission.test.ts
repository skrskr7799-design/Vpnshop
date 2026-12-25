import { expect, it } from "vitest";
import { frozenPolicies } from "../research/policy-registry";
import { isProtectedRead } from "./read-admission";
it("selects only the reviewed default GET and HEAD declarations, never custom or mutating routes",()=>{
  for(const realm of ["public","admin"] as const){
    const selected=frozenPolicies(realm).filter(row=>isProtectedRead(realm,row.method,row.template));
    expect(selected).toHaveLength(realm==="public"?14:6);
    expect(selected.every(row=>row.policy.kind==="default")).toBe(true);
    expect(selected.every(row=>row.method==="GET"||row.method==="HEAD")).toBe(true);
  }
  expect(isProtectedRead("public","POST","/api/me/subscription/management")).toBe(false);
  expect(isProtectedRead("public","GET","/api/me/subscription/devices")).toBe(false);
  expect(isProtectedRead("public","POST","/webhooks/platega/:account")).toBe(false);
  expect(isProtectedRead("admin","GET","/api/operations/metrics/snapshot")).toBe(false);
  expect(isProtectedRead("admin","POST","/api/users/search")).toBe(false);
});
