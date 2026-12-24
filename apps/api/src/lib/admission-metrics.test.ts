import { expect, it } from "vitest";
import { renderAdmissionMetrics } from "./admission-metrics";
import { createReadAdmission } from "./read-admission";
import { ResourceLane } from "./resource-lane";

function series(output:string){
  return output.split("\n").filter(line=>line&&!line.startsWith("#")).map(line=>line.slice(0,line.lastIndexOf(" ")));
}
it("keeps a fixed zero-initialized schema with no extra series when policies are enabled",()=>{
  const disabled=renderAdmissionMetrics(null,null);
  const enabled=renderAdmissionMetrics(createReadAdmission("public",()=>0).snapshot(),
    new ResourceLane({active:2,waiting:0,waitMs:1}).snapshot());
  expect(series(disabled)).toHaveLength(33);
  expect(new Set(series(disabled)).size).toBe(33);
  expect(series(enabled)).toEqual(series(disabled));
  expect(disabled).toContain('mzt_admission_policy_enabled{policy="verified_read"} 0');
  expect(disabled).toContain('mzt_admission_lane_limit{lane="password"} 0');
  expect(enabled).toContain('mzt_admission_policy_enabled{policy="verified_read"} 1');
  expect(enabled).toContain('mzt_admission_policy_enabled{policy="password"} 1');
  expect(enabled).toContain('mzt_admission_lane_limit{lane="password"} 2');
  expect(enabled).toContain('mzt_admission_lane_limit{lane="read_handler"} 8');
  expect(enabled).toContain('mzt_admission_read_bucket_limit{scope="actor"} 10000');
  for(const line of disabled.split("\n").filter(line=>line&&!line.startsWith("#")))expect(line.endsWith(" 0")).toBe(true);
});
