import { useEffect, useRef, useState, type PointerEvent } from "react";

const clamp = (n: number) => Math.min(1, Math.max(0, n));

// Forma study: attraction 220, damping exp(-19dt), step cap 32 ms.
// Only an interaction starts a frame loop; it stops at rest or on unmount.
export function useStudyMotion() {
  const [fraction, display] = useState(0);
  const [targetPercent, targetDisplay] = useState(0);
  const value = useRef(0), target = useRef(0), velocity = useRef(0);
  const frame = useRef(0), stamp = useRef(0);
  const drag = useRef<{ x: number; start: number; width: number; moved: boolean } | null>(null);
  function publish() {
    display(clamp(value.current));
  }
  function stop() {
    cancelAnimationFrame(frame.current);
    frame.current = 0;
  }
  function tick(ms: number) {
    frame.current = 0;
    const dt = Math.min(.032, (ms - stamp.current) / 1000 || .016);
    stamp.current = ms;
    velocity.current += (target.current - value.current) * 220 * dt;
    velocity.current *= Math.exp(-19 * dt);
    value.current += velocity.current * dt;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches ||
        Math.abs(value.current - target.current) + Math.abs(velocity.current) < .001) {
      value.current = target.current;
      velocity.current = 0;
    } else frame.current = requestAnimationFrame(tick);
    publish();
  }
  function aim(q: number, instant = false) {
    target.current = clamp(q);
    targetDisplay(Math.round(target.current * 100));
    if (instant || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      stop();
      velocity.current = 0;
      value.current = target.current;
      publish();
    } else if (!frame.current) {
      stamp.current = performance.now();
      frame.current = requestAnimationFrame(tick);
    }
  }
  useEffect(() => () => {
    cancelAnimationFrame(frame.current);
    frame.current = 0;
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
