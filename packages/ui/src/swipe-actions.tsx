import { useEffect, useId, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { buttonClass } from "./index";
import { Icon } from "./icons";

/** Horizontal intention is locked before capture; vertical movement remains native. */
export function swipeIntent(dx: number, dy: number): "pending" | "horizontal" | "vertical" {
  if (Math.max(Math.abs(dx),Math.abs(dy)) < 8) return "pending";
  return Math.abs(dx) > Math.abs(dy) ? "horizontal" : "vertical";
}
export function swipeOffset(dx: number, width: number, expanded: boolean): number {
  return Math.max(-width,Math.min(0,(expanded ? -width : 0)+dx));
}
export function swipeCommit(offset: number, width: number): boolean {
  return width > 0 && offset < -width/2;
}
type Gesture = { id: number; x: number; y: number; width: number; startOpen: boolean; active: boolean; offset: number };

/** The gesture only reveals caller-supplied actions. Native button is the
 * non-gesture path; no callback for the action is ever invoked by a swipe. */
export function SwipeActions({ children, action, label, expanded, onExpandedChange, disabled = false }: {
  children: ReactNode; action: ReactNode; label: string; expanded: boolean;
  onExpandedChange: (expanded: boolean) => void; disabled?: boolean;
}) {
  const id = useId();
  const foreground = useRef<HTMLDivElement>(null);
  const actionRef = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const suppressClick = useRef(false);
  const [mobile, setMobile] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(max-width: 819px)");
    const update = () => setMobile(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  function reset() {
    const g = gesture.current;
    gesture.current = null;
    const node = foreground.current;
    if (!node) return;
    node.removeAttribute("data-dragging");
    node.style.removeProperty("--mz-swipe-offset");
    if (g && node.hasPointerCapture(g.id)) node.releasePointerCapture(g.id);
  }
  useEffect(() => {
    const g = gesture.current;
    if (g && (!mobile || disabled || g.startOpen !== expanded)) {
      gesture.current = null;
      const node = foreground.current;
      node?.removeAttribute("data-dragging");
      node?.style.removeProperty("--mz-swipe-offset");
      if (node?.hasPointerCapture(g.id)) node.releasePointerCapture(g.id);
    }
  }, [mobile, disabled, expanded]);
  function change(next: boolean) {
    if ((next && foreground.current?.contains(document.activeElement)) ||
        (!next && actionRef.current?.contains(document.activeElement))) toggle.current?.focus({preventScroll:true});
    onExpandedChange(next);
  }
  function down(event: PointerEvent<HTMLDivElement>) {
    suppressClick.current = false;
    if (!mobile || disabled || !event.isPrimary || event.button !== 0 ||
        (event.pointerType !== "touch" && event.pointerType !== "pen") ||
        (event.target instanceof Element && event.target.closest("a,button,input,label,select,textarea,[role=button]"))) return;
    const width = actionRef.current?.offsetWidth ?? 0;
    if (!width) return;
    gesture.current = { id:event.pointerId, x:event.clientX, y:event.clientY, width, startOpen:expanded, active:false, offset:expanded ? -width : 0 };
  }
  function move(event: PointerEvent<HTMLDivElement>) {
    const g = gesture.current;
    if (!g || event.pointerId !== g.id) return;
    const dx = event.clientX-g.x, dy = event.clientY-g.y;
    if (!g.active) {
      const intent = swipeIntent(dx,dy);
      if (intent === "pending") return;
      if (intent === "vertical") { reset(); return; }
      g.active = true;
      suppressClick.current = true;
      event.currentTarget.setPointerCapture(g.id);
      event.currentTarget.dataset.dragging = "true";
    }
    g.offset = swipeOffset(dx,g.width,g.startOpen);
    event.currentTarget.style.setProperty("--mz-swipe-offset",g.offset+"px");
  }
  function up(event: PointerEvent<HTMLDivElement>) {
    const g = gesture.current;
    if (!g || event.pointerId !== g.id) return;
    if (g.active) change(swipeCommit(g.offset,g.width));
    reset();
  }
  return <div className="mz-swipe-actions" data-expanded={expanded} onKeyDown={event => {
    if (mobile && expanded && event.key === "Escape" && !event.defaultPrevented) {
      event.preventDefault(); event.stopPropagation(); reset(); change(false);
    }
  }}>
    <div className="mz-swipe-viewport">
      <div className="mz-swipe-action" id={id} ref={actionRef} inert={mobile && !expanded}>{action}</div>
      <div className="mz-swipe-foreground" ref={foreground} onPointerDown={down} onPointerMove={move} onPointerUp={up}
        onPointerCancel={event => { if (gesture.current?.id === event.pointerId) reset(); }}
        onLostPointerCapture={event => { if (event.target === event.currentTarget && gesture.current?.id === event.pointerId) reset(); }}
        onClickCapture={event => { if (suppressClick.current && event.detail > 0) { event.preventDefault(); event.stopPropagation(); suppressClick.current = false; } }}>
        <div inert={mobile && expanded}>{children}</div>
      </div>
    </div>
    <button ref={toggle} type="button" className={buttonClass("quiet",false,true)+" mz-icon-button mz-swipe-toggle"} aria-label={(expanded ? "Скрыть действия: " : "Показать действия: ") + label}
      aria-expanded={expanded} aria-controls={id} disabled={disabled} onClick={() => { reset(); change(!expanded); }}>
      <Icon name="more" size={20}/>
    </button>
  </div>;
}
