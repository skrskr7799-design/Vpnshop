import { describe, expect, it, vi } from "vitest";
import { ResourceLane } from "./resource-lane";

function deferred<T>() {
  let resolve!: (value:T) => void;
  let reject!: (error:unknown) => void;
  const promise = new Promise<T>((yes,no)=>{resolve=yes;reject=no;});
  return {promise,resolve,reject};
}
const lane = (active=1,waiting=2,waitMs=10000) => new ResourceLane({active,waiting,waitMs});

describe("RLP-02 bounded resource lane",()=>{
  it("owns a slot before starting work, preserves FIFO and rejects overflow without starting it",async()=>{
    const gate=lane(), first=deferred<number>(), second=deferred<number>();
    const order:number[]=[];
    const a=gate.run(()=>{order.push(1);return first.promise;});
    const b=gate.run(()=>{order.push(2);return second.promise;});
    const c=gate.run(()=>{order.push(3);return 3;});
    try {
      expect(order).toEqual([1]);
      expect(gate.snapshot()).toMatchObject({active:1,waiting:2,peakWaiting:2});
      expect(await gate.run(()=>{order.push(4);return 4;})).toEqual({admitted:false,reason:"full"});
      first.resolve(1);
      expect(await a).toEqual({admitted:true,value:1});
      expect(order).toEqual([1,2]);
      second.resolve(2);
      expect(await b).toEqual({admitted:true,value:2});
      expect(await c).toEqual({admitted:true,value:3});
      expect(order).toEqual([1,2,3]);
      expect(gate.snapshot()).toMatchObject({active:0,waiting:0,started:3,completed:3,peakActive:1,refusals:{full:1}});
    } finally {first.resolve(1);second.resolve(2);gate.close();await Promise.allSettled([a,b,c]);}
  });

  it("aborting running work never releases its slot before native completion",async()=>{
    const gate=lane(1,0), hold=deferred<string>(), controller=new AbortController();
    const job=gate.run(()=>hold.promise,controller.signal);
    try{
      controller.abort();
      expect(gate.snapshot().active).toBe(1);
      expect(await gate.run(()=>1)).toEqual({admitted:false,reason:"full"});
      hold.resolve("settled");
      expect(await job).toEqual({admitted:true,value:"settled"});
      expect(gate.snapshot().active).toBe(0);
      expect(await gate.run(()=>2)).toEqual({admitted:true,value:2});
    }finally{hold.resolve("settled");gate.close();await job;}
  });

  it("removes cancelled waiters and does not invoke their work",async()=>{
    const gate=lane(1,1),hold=deferred<number>(),controller=new AbortController();
    const job=gate.run(()=>hold.promise), never=vi.fn(()=>1);
    const queued=gate.run(never,controller.signal);
    try{
      controller.abort();
      expect(await queued).toEqual({admitted:false,reason:"cancelled"});
      expect(await gate.run(never,controller.signal)).toEqual({admitted:false,reason:"cancelled"});
      expect(gate.snapshot().waiting).toBe(0);
      const replacement=gate.run(()=>2);
      hold.resolve(1);await job;
      expect(await replacement).toEqual({admitted:true,value:2});
      expect(never).not.toHaveBeenCalled();
    }finally{hold.resolve(1);gate.close();await job;}
  });

  it("expires waiting work without releasing an active permit or leaving a timer",async()=>{
    vi.useFakeTimers({toFake:["setTimeout","clearTimeout","performance"]});
    const gate=lane(1,1,50),hold=deferred<number>(),never=vi.fn(()=>1);
    const job=gate.run(()=>hold.promise),queued=gate.run(never);
    try{
      await vi.advanceTimersByTimeAsync(49);
      expect(gate.snapshot()).toMatchObject({active:1,waiting:1});
      await vi.advanceTimersByTimeAsync(1);
      expect(await queued).toEqual({admitted:false,reason:"expired"});
      expect(gate.snapshot()).toMatchObject({active:1,waiting:0});
      expect(never).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);
      hold.resolve(1);await job;
      expect(gate.snapshot().active).toBe(0);
    }finally{hold.resolve(1);gate.close();await job;vi.useRealTimers();}
  });

  it("releases after synchronous throws and asynchronous rejection",async()=>{
    const gate=lane(),hold=deferred<number>();
    try{
      await expect(gate.run(()=>{throw new Error("sync fixture");})).rejects.toThrow("sync fixture");
      const job=gate.run(()=>hold.promise);
      const rejected=expect(job).rejects.toThrow("async fixture");
      const next=gate.run(()=>42);
      hold.reject(new Error("async fixture"));
      await rejected;
      expect(await next).toEqual({admitted:true,value:42});
      expect(gate.snapshot()).toMatchObject({active:0,waiting:0,started:3,completed:3});
    }finally{gate.close();}
  });

  it("closes queued work while letting active work settle, idempotently",async()=>{
    const gate=lane(),hold=deferred<number>(),never=vi.fn(()=>1);
    const job=gate.run(()=>hold.promise),queued=gate.run(never);
    try{
      gate.close();gate.close();
      expect(await queued).toEqual({admitted:false,reason:"closed"});
      expect(await gate.run(never)).toEqual({admitted:false,reason:"closed"});
      expect(gate.snapshot()).toMatchObject({active:1,waiting:0,closed:true});
      hold.resolve(1);await job;
      expect(gate.snapshot().active).toBe(0);
      expect(never).not.toHaveBeenCalled();
    }finally{hold.resolve(1);gate.close();await job;}
  });

  it("keeps independently reserved lanes available while expensive work saturates",async()=>{
    const costly=lane(2,0),reads=lane(1,0),probe=lane(1,0),hold=deferred<number>();
    const jobs=[costly.run(()=>hold.promise),costly.run(()=>hold.promise)];
    try{
      expect(await costly.run(()=>3)).toEqual({admitted:false,reason:"full"});
      expect(await reads.run(()=>4)).toEqual({admitted:true,value:4});
      expect(await probe.run(()=>5)).toEqual({admitted:true,value:5});
      expect(costly.snapshot().active).toBe(2);
    }finally{hold.resolve(1);await Promise.all(jobs);costly.close();reads.close();probe.close();}
  });

  it("validates and copies bounded configuration",async()=>{
    expect(()=>lane(0)).toThrow(RangeError);
    expect(()=>lane(1,257)).toThrow(RangeError);
    expect(()=>lane(1,1,0)).toThrow(RangeError);
    const config={active:1,waiting:0,waitMs:1000},gate=new ResourceLane(config),hold=deferred<number>();
    config.active=20;config.waiting=20;
    const job=gate.run(()=>hold.promise);
    try{expect(await gate.run(()=>2)).toEqual({admitted:false,reason:"full"});}
    finally{hold.resolve(1);await job;gate.close();}
  });
});
