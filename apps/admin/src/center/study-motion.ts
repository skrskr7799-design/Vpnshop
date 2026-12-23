import { useEffect, useRef, useState, type PointerEvent } from "react";
import { runMotionFrames } from "@vpn/ui/motion/policy";

const clamp = (n: number) => Math.min(1, Math.max(0, n));

// Forma study: attraction 220, damping exp(-19dt), step cap 32 ms.
// Only an interaction starts a frame loop; it stops at rest or on unmount.
export function useStudyMotion() {
  const [fraction, display] = useState(0);
  const [targetPercent, targetDisplay] = useState(0);
  const value = useRef(0), target = useRef(0), velocity = useRef(0);
  const cancelMotion = useRef<(() => void) | null>(null), stamp = useRef(0);
  const drag = useRef<{ x: number; start: number; width: number; moved: boolean } | null>(null);
  function publish() {
    display(clamp(value.current));
  }
  function stop() {
    cancelMotion.current?.();
    cancelMotion.current = null;
  }
  function settle() {
    cancelMotion.current = null;
    value.current = target.current;
    velocity.current = 0;
    publish();
  }
  function tick(ms: number) {
    const dt = Math.min(.032, (ms - stamp.current) / 1000 || .016);
    stamp.current = ms;
    velocity.current += (target.current - value.current) * 220 * dt;
    velocity.current *= Math.exp(-19 * dt);
    value.current += velocity.current * dt;
    if (Math.abs(value.current - target.current) + Math.abs(velocity.current) < .001) return false;
    publish();
    return true;
  }
  function aim(q: number, instant = false) {
    target.current = clamp(q);
    targetDisplay(Math.round(target.current * 100));
    if (instant) {
      stop();
      settle();
    } else if (!cancelMotion.current) {
      stamp.current = performance.now();
      let settled = false;
      const cancel = runMotionFrames(tick, () => { settled = true; settle(); });
      if (!settled) cancelMotion.current = cancel;
    }
  }
  useEffect(() => () => {
    cancelMotion.current?.();
    cancelMotion.current = null;
    drag.current = null;
  }, []);
  const pointer = {
    onPointerDown(e: PointerEvent<SVGSVGElement>) {
      if (!e.isPrimary || e.button !== 0) return;
      drag.current = { x: e.clientX, start: clamp(value.current),
        width: Math.max(1, e.currentTarget.getBoundingClientRect().width), moved: false };
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove(e: PointerEvent<SVGSVGElement>) {
      const d = drag.current;
      if (!d || !e.isPrimary) return;
      const dx = e.clientX - d.x;
      if (Math.abs(dx) > 4) d.moved = true;
      if (d.moved) aim(d.start + dx / (d.width * .68), true);
    },
    onPointerUp(e: PointerEvent<SVGSVGElement>) {
      if (!drag.current || !e.isPrimary) return;
      const moved = drag.current.moved;
      drag.current = null;
      if (moved) aim(clamp(value.current), true);
      else aim(target.current < .5 ? 1 : 0);
    },
    onPointerCancel() {
      drag.current = null;
      aim(clamp(value.current), true);
    },
    onLostPointerCapture() { drag.current = null; },
  };
  return { fraction, targetPercent, set: (n: number) => aim(n / 100), pointer };
}
