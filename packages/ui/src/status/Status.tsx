import { getStatus, type StatusAudience, type StatusCode, type StatusPresentation, type StatusRegistry } from "./core";
import { StatusSymbol } from "./symbols";
import { statusToneTokens } from "./tokens";

export type StatusMode = "semantic" | "compact" | "detailed";
export function StatusView({ presentation, mode = "semantic" }: { presentation: StatusPresentation; mode?: StatusMode }) {
  return <span className="mz-semantic-status" data-mode={mode} data-tone={presentation.tone} data-known={presentation.known} style={{ color: `var(${statusToneTokens[presentation.tone]})` }}>
    <StatusSymbol symbol={presentation.symbol} shieldVariant={presentation.shieldVariant} size={mode === "compact" ? 14 : mode === "detailed" ? 20 : 16} />
    <span className="mz-semantic-status__copy">
      <span className="mz-semantic-status__label">{presentation.label}</span>
      {mode === "detailed" && <span className="mz-semantic-status__description">{presentation.description}</span>}
    </span>
  </span>;
}

/** Explicit registry, no eager global map. For unknown input use lookupStatus + StatusView. */
export function Status<R extends StatusRegistry>({ registry, value, audience = "customer", mode }: {
  registry: R; value: NoInfer<StatusCode<R>>; audience?: StatusAudience; mode?: StatusMode;
}) {
  return <StatusView presentation={getStatus(registry, value, audience)} mode={mode} />;
}
