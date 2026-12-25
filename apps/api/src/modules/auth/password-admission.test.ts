import { afterEach, expect, it, vi } from "vitest";
import { renderAdmissionMetrics } from "../../lib/admission-metrics";
const native = vi.hoisted(()=>({
  hash: vi.fn(async (_plain:string,_options:unknown)=>"fixture-hash"),
  verify: vi.fn(async (_hash:string,_plain:string)=>true),
}));
vi.mock("@node-rs/argon2",()=>native);
afterEach(()=>{vi.unstubAllEnvs();vi.resetModules();vi.clearAllMocks();});

it.each([undefined, "1"])("startup setting %s admits one native call and refuses the next until completion",async(slots)=>{
  vi.stubEnv("PASSWORD_ADMISSION_SLOTS",slots);
  vi.resetModules();
  const password=await import("./password");
  await password.verifyAgainstDummy("fixture");
  let release!: (value:boolean)=>void;
  const held=new Promise<boolean>(resolve=>{release=resolve;});
  native.verify.mockImplementationOnce(()=>held);
  const pending=password.verifyPassword("fixture-hash","fixture");
  const denied=password.hashPassword("fixture");
  try{
    await expect(denied).rejects.toMatchObject({statusCode:503,code:"ADMISSION_CAPACITY",retryAfterSeconds:1});
    expect(native.hash).toHaveBeenCalledTimes(1);
    const busy=renderAdmissionMetrics(null,password.passwordAdmissionSnapshot());
    expect(busy).toContain('mzt_admission_policy_enabled{policy="password"} 1');
    expect(busy).toContain('mzt_admission_lane_active{lane="password"} 1');
    expect(busy).toContain('mzt_admission_lane_refusals_total{lane="password",reason="full"} 1');
    release(true);
    expect(await pending).toBe(true);
    expect(await password.hashPassword("fixture")).toBe("fixture-hash");
    expect(native.hash).toHaveBeenCalledTimes(2);
    const recovered=renderAdmissionMetrics(null,password.passwordAdmissionSnapshot());
    expect(recovered).toContain('mzt_admission_lane_active{lane="password"} 0');
    expect(recovered).toContain('mzt_admission_lane_completed_total{lane="password"} 3');
  }finally{release(true);await Promise.allSettled([pending,denied]);}
});

it("explicit zero restores legacy native execution",async()=>{
  vi.stubEnv("PASSWORD_ADMISSION_SLOTS","0");
  vi.resetModules();
  const password=await import("./password");
  expect(password.passwordAdmissionSnapshot()).toBeNull();
  await expect(Promise.all([password.hashPassword("fixture"),password.hashPassword("fixture")]))
    .resolves.toEqual(["fixture-hash","fixture-hash"]);
});
