/** RLP-02 experimental process-local admission. No work begins before a slot
 * is owned. A caller's abort can cancel waiting work, never release running work.
 * Independent lanes reserve admission slots, not physical CPU or DB capacity.
 */
export type LaneRefusal = "full" | "expired" | "cancelled" | "closed";
export type LaneResult<T> = { admitted: true; value: T } | { admitted: false; reason: LaneRefusal };
export type LaneLimits = Readonly<{ active: number; waiting: number; waitMs: number }>;
type Waiter = {
  start: () => void;
  refuse: (reason: LaneRefusal) => void;
  detach: () => void;
  signal?: AbortSignal;
  deadline: number;
};

export class ResourceLane {
  private readonly limits: LaneLimits;
  private readonly queue: Waiter[] = [];
  private active = 0;
  private peakActive = 0;
  private peakWaiting = 0;
  private started = 0;
  private completed = 0;
  private closed = false;
  private readonly refusals: Record<LaneRefusal, number> = {full:0,expired:0,cancelled:0,closed:0};

  constructor(limits: LaneLimits) {
    const valid = (n: number, min: number, max: number) => Number.isSafeInteger(n) && n >= min && n <= max;
    if (!valid(limits.active,1,128) || !valid(limits.waiting,0,256) || !valid(limits.waitMs,1,60000)) {
      throw new RangeError("Invalid resource lane limits");
    }
    this.limits = {...limits};
  }

  snapshot() {
    return {active:this.active,waiting:this.queue.length,activeLimit:this.limits.active,peakActive:this.peakActive,peakWaiting:this.peakWaiting,
      started:this.started,completed:this.completed,closed:this.closed,refusals:{...this.refusals}};
  }

  private drain() {
    while (!this.closed && this.active < this.limits.active && this.queue.length) {
      const entry = this.queue.shift()!;
      entry.detach();
      if (entry.signal?.aborted) entry.refuse("cancelled");
      else if (performance.now() >= entry.deadline) entry.refuse("expired");
      else entry.start();
    }
  }

  run<T>(task: () => Promise<T> | T, signal?: AbortSignal): Promise<LaneResult<T>> {
    return new Promise((resolve,reject) => {
      const refuse = (reason: LaneRefusal) => {
        this.refusals[reason]++;
        resolve({admitted:false,reason});
      };
      if (this.closed) {refuse("closed");return;}
      if (signal?.aborted) {refuse("cancelled");return;}
      const start = () => {
        this.active++;
        this.started++;
        this.peakActive = Math.max(this.peakActive,this.active);
        void (async () => {
          try { resolve({admitted:true,value:await task()}); }
          catch (error) { reject(error); }
          finally { this.active--; this.completed++; this.drain(); }
        })();
      };
      if (this.active < this.limits.active && !this.queue.length) {start();return;}
      if (this.queue.length >= this.limits.waiting) {refuse("full");return;}
      let timer: ReturnType<typeof setTimeout> | undefined;
      const cancel = () => remove("cancelled");
      const entry: Waiter = {start,refuse,signal,deadline:performance.now()+this.limits.waitMs,
        detach:() => {if(timer!==undefined)clearTimeout(timer);signal?.removeEventListener("abort",cancel);}};
      const remove = (reason: LaneRefusal) => {
        const index = this.queue.indexOf(entry);
        if (index < 0) return;
        this.queue.splice(index,1);
        entry.detach();refuse(reason);this.drain();
      };
      this.queue.push(entry);
      this.peakWaiting = Math.max(this.peakWaiting,this.queue.length);
      timer = setTimeout(() => remove("expired"),this.limits.waitMs);
      signal?.addEventListener("abort",cancel,{once:true});
    });
  }

  close() {
    this.closed = true;
    for (const entry of this.queue.splice(0)) {entry.detach();entry.refuse("closed");}
  }
}
