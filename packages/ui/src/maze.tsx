import { useEffect, useId, useRef } from "react";
import { mazeRings, mazeSpokes } from "./assets/maze-v5";

const glints = new URL("./assets/maze-v5-glints.svg", import.meta.url).href;

export function LabyrinthBackground({ scene = "edge" }: { scene?: "login" | "edge" | "admin" }) {
  const container = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const node = container.current;
    const update = () => node?.toggleAttribute("data-mzt-page-hidden", document.hidden);
    update();
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);
  return <span ref={container} className="mz-labyrinth-layer" aria-hidden="true">
    <OrbitMaze className={`mz-labyrinth mz-labyrinth--${scene}`} />
  </span>;
}

export function SubscriptionChronograph({ days, fraction, warning }: { days: number | null; fraction?: number; warning: boolean }) {
  return <div className="mz-chronograph" data-warning={warning || undefined}>
    <OrbitMaze className="mz-chronograph__maze" remaining={fraction} />
    {days !== null && <div className="mz-chronograph__reading"><strong>{days}</strong><span>дн. осталось</span></div>}
  </div>;
}

function OrbitMaze({ className, remaining }: { className: string; remaining?: number }) {
  const gradientId = useId();
  return <svg className={className} viewBox="0 0 1000 1000" aria-hidden="true" focusable="false" fill="none">
    <defs>
      <linearGradient id={gradientId} x2=".8" y2="1">
        <stop stopColor="#79609C" />
        <stop offset=".48" stopColor="#534278" />
        <stop offset="1" stopColor="#61507B" />
      </linearGradient>
    </defs>
    <g stroke={`url(#${gradientId})`} strokeWidth="17" strokeLinecap="butt">
      {mazeRings.map(path => <path key={path} d={path} className="mz-orbit-ring" />)}
      <path d={mazeSpokes} className="mz-orbit-spokes" />
    </g>
    <image className="mz-orbit-glints" href={glints} width="1000" height="1000" />
    {remaining !== undefined && <g strokeWidth="9">
      <circle cx="500" cy="500" r="490" pathLength="100" stroke="var(--mz-line)" strokeDasharray="1 1" />
      {remaining > 0 && <circle cx="500" cy="500" r="490" pathLength="1" stroke="currentColor"
        strokeDasharray={`${Math.min(1, remaining)} 1`} transform="rotate(-90 500 500)" />}
    </g>}
  </svg>;
}
