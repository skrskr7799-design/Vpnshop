import { describe, expect, it } from "vitest";
import { parseMotionDuration } from "./motion-policy";

describe("FA-02B CSS motion contract", () => {
  it.each([["280ms", 280], [" .28s ", 280], ["0.28s", 280], ["1800ms", 1800], ["3s", 3000], ["", 0], ["0ms", 0], ["-1s", 0], ["var(--mz-motion-slide)", 0], ["12px", 0], ["1s, 2s", 0]] as const)("parses resolved token %s as %s ms", (value, expected) => {
    expect(parseMotionDuration(value)).toBe(expected);
  });
});


// A small deterministic browser substitute; no timing or real DOM dependency.
import { afterEach, vi } from "vitest";
import { runMotionFrames, motionPreference } from "./motion-policy";
afterEach(() => vi.unstubAllGlobals());
function fixture() {
  const reduced = Object.assign(new EventTarget(), {matches:false});
  const forced = Object.assign(new EventTarget(), {matches:false});
  let project = false;
  const doc = Object.assign(new EventTarget(), {visibilityState:"visible",
    documentElement:{hasAttribute:()=>project}});
  const callbacks = new Map<number,FrameRequestCallback>();
  let seq=0;
  let notify=()=>{};
  const disconnect=vi.fn();
  vi.stubGlobal("window",{matchMedia:(s:string)=>s.includes("forced-colors")?forced:reduced});
  vi.stubGlobal("document",doc);
  vi.stubGlobal("MutationObserver",class {
    constructor(fn:()=>void){notify=fn;}
    observe(){}
    disconnect(){disconnect();}
  });
  vi.stubGlobal("requestAnimationFrame",(fn:FrameRequestCallback)=>{callbacks.set(++seq,fn);return seq;});
  vi.stubGlobal("cancelAnimationFrame",(id:number)=>callbacks.delete(id));
  return {reduced,forced,doc,callbacks,disconnect,
    project:()=>{project=true;notify();},
    frame:(now:number)=>{const pending=[...callbacks.values()];callbacks.clear();pending.forEach(fn=>fn(now));}};
}
describe("FA-04 motion lifecycle",()=>{
  it("settles once at rest, with no scheduled frames or observers",()=>{
    const f=fixture(),settle=vi.fn(),step=vi.fn((t:number)=>t<32);
    const cancel=runMotionFrames(step,settle);
    f.frame(16);f.frame(32);f.frame(48);
    cancel();
    expect(step).toHaveBeenCalledTimes(2);
    expect(settle).toHaveBeenCalledTimes(1);
    expect(f.callbacks.size).toBe(0);
    expect(f.disconnect).toHaveBeenCalledTimes(1);
  });
  it.each(["reduced","forced","project","hidden"] as const)("settles immediately on %s policy change",kind=>{
    const f=fixture(),settle=vi.fn(),step=vi.fn(()=>true);
    runMotionFrames(step,settle);
    f.frame(16);
    if(kind==="project")f.project();
    else if(kind==="hidden"){f.doc.visibilityState="hidden";f.doc.dispatchEvent(new Event("visibilitychange"));}
    else {f[kind].matches=true;f[kind].dispatchEvent(new Event("change"));}
    expect(settle).toHaveBeenCalledTimes(1);
    expect(f.callbacks.size).toBe(0);
    f.frame(32);
    expect(step).toHaveBeenCalledTimes(1);
    expect(f.disconnect).toHaveBeenCalledTimes(1);
  });
  it("disposal never paints a stale result",()=>{
    const f=fixture(),settle=vi.fn(),step=vi.fn(()=>true);
    const cancel=runMotionFrames(step,settle);
    cancel();cancel();f.frame(16);f.project();
    expect(step).not.toHaveBeenCalled();expect(settle).not.toHaveBeenCalled();
    expect(f.disconnect).toHaveBeenCalledTimes(1);
  });
  it("does not allocate frames or observers under initial reduced motion",()=>{
    const f=fixture(),settle=vi.fn(),step=vi.fn(()=>true);
    f.reduced.matches=true;
    runMotionFrames(step,settle,motionPreference());
    expect(settle).toHaveBeenCalledTimes(1);expect(f.callbacks.size).toBe(0);
    expect(f.disconnect).not.toHaveBeenCalled();
  });
});
