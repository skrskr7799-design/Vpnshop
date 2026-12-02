import { useEffect, useId, useRef, type CSSProperties } from "react";
import { mazeRings, mazeSpokes } from "./assets/maze-v5";

const glints = new URL("./assets/maze-v5-glints.svg", import.meta.url).href;

export const mazeOpeningMs = 740;
const ringOffsets = [-22, 24, -18, 34, -24, 24, -30, 17];
const route = "M973 500H500";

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

export function MazeOpening() {
  return <div className="mz-maze-opening" role="status" aria-label="Открываем кабинет">
    <OrbitMaze className="mz-maze-opening__maze" opening />
  </div>;
}

function OrbitMaze({ className, opening = false, remaining }: { className: string; opening?: boolean; remaining?: number }) {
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
      {mazeRings.map((path, index) =>
        <path key={path} d={path} className="mz-orbit-ring"
          style={{ "--mz-ring-offset": `${ringOffsets[index]}deg` } as CSSProperties} />)}
      <path d={mazeSpokes} className="mz-orbit-spokes" />
    </g>
    {!opening && <image className="mz-orbit-glints" href={glints} width="1000" height="1000" />}
    {remaining !== undefined && <g strokeWidth="9">
      <circle cx="500" cy="500" r="490" pathLength="100" stroke="var(--mz-line)" strokeDasharray="1 1" />
      {remaining > 0 && <circle cx="500" cy="500" r="490" pathLength="1" stroke="currentColor"
        strokeDasharray={`${Math.min(1, remaining)} 1`} transform="rotate(-90 500 500)" />}
    </g>}
    {opening && <g className="mz-orbit-light">
      <path d={route} pathLength="100" className="mz-orbit-trail" />
      <circle r="8" opacity="0" fill="#f2e5ff">
        <animateMotion path={route} begin="250ms" dur="390ms" fill="freeze" />
        <animate attributeName="opacity" values="0;1;1;0" keyTimes="0;.1;.8;1" begin="250ms" dur="430ms" />
      </circle>
      <circle cx="500" cy="500" className="mz-orbit-center" r="11" />
    </g>}
  </svg>;
}

export async function playEntry(show: () => void, signal?: AbortSignal) {
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  if (motion.matches || document.documentElement.hasAttribute("data-mzt-reduce-motion") || document.hidden || signal?.aborted) return;

  show();
  await new Promise<void>(resolve => {
    const timer = window.setTimeout(finish, mazeOpeningMs);

    function finish() {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", finish);
      motion.removeEventListener("change", finish);
      signal?.removeEventListener("abort", finish);
      resolve();
    }

    document.addEventListener("visibilitychange", finish);
    motion.addEventListener("change", finish);
    signal?.addEventListener("abort", finish);
  });
}
