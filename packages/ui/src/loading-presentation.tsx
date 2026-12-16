import { QuietLoad as TraceQuietLoad, LivingRefresh as TraceLivingRefresh } from "./loading";
import { LocalQuietLoad, LocalLivingRefresh } from "./local-motion";

export type LoadingMotion = "trace" | "dots";

/** Shared read-state presentation; preserve original trace implementation and DOM. */
export function QuietLoad({ motion = "trace", label }: { motion?: LoadingMotion; label?: string }) {
  return motion === "dots" ? <LocalQuietLoad label={label} /> : <TraceQuietLoad label={label} />;
}

/** Active is the caller's real request state; both variants reserve the same slot. */
export function LivingRefresh({ motion = "trace", active, label }: { motion?: LoadingMotion; active: boolean; label?: string }) {
  return motion === "dots" ? <LocalLivingRefresh active={active} label={label} /> : <TraceLivingRefresh active={active} label={label} />;
}
