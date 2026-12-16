import type { ReactNode } from "react";
import { geometryAttributes } from "./geometry/core";

export type SkeletonLayout = "records" | "compact-records" | "catalog" | "detail" | "subscription" | "metrics";
function Trace() {
  return <svg className="mz-load-trace" viewBox="0 0 24 24" width="24" height="24" fill="none" aria-hidden="true" focusable="false">
    <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity=".25" strokeWidth="1.5" />
    <path d="M12 3A9 9 0 0 1 21 12" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    <circle cx="21" cy="12" r="1.3" fill="currentColor" />
  </svg>;
}
/** A bounded local waiting cue, not a progress or completion indicator. */
function LocalDots({ active = true }: { active?: boolean }) {
  return <svg className="mz-local-dots" data-local-active={active} viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true" focusable="false">
    <circle cx="4" cy="12" r="2.4" /><circle cx="12" cy="12" r="2.4" /><circle cx="20" cy="12" r="2.4" />
  </svg>;
}
export function QuietLoad({ label = "Загрузка…", motion = "trace" }: { label?: string; motion?: "trace" | "dots" }) {
  return <span className="mz-quiet-load" role="status">{motion === "dots" ? <LocalDots /> : <Trace />}{label}</span>;
}
/** The caller supplies actual request state. Reserve space without announcing an inactive request. */
export function LivingRefresh({ active, label = "Обновляем данные…" }: { active: boolean; label?: string }) {
  return <span className="mz-living-refresh" data-refresh-active={active} role="status">
    <span className="mz-refresh-reserve" aria-hidden="true"><LocalDots active={false} />{label}</span>
    {active && <span className="mz-refresh-current"><LocalDots />{label}</span>}
  </span>;
}
type BarSize = "short" | "medium" | "long" | "value" | "button" | "icon" | "badge";
function Bar({ size = "medium" }: { size?: BarSize }) {
  return <span className="mz-load-bar" data-load-bar={size} />;
}
function Surface({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={"mz-card mz-load-surface " + className} {...geometryAttributes()}>{children}</div>;
}
function RecordRow() {
  return <div className="mz-load-record"><Bar size="icon" /><div className="mz-load-lines"><Bar size="long" /><Bar size="short" /></div><Bar size="badge" /></div>;
}
/** Only an illustrative outline; never instantiate the protected live subscription chronograph. */
function SubscriptionOutline() {
  return <svg className="mz-load-clock" viewBox="0 0 104 104" aria-hidden="true" focusable="false" fill="none">
    <circle cx="52" cy="52" r="46" stroke="currentColor" strokeOpacity=".6" strokeWidth="1.5" />
    <circle cx="52" cy="52" r="38" stroke="currentColor" strokeOpacity=".28" strokeWidth="5" />
    <path d="M52 7v6M52 91v6M7 52h6M91 52h6M20 20l4 4M80 80l4 4M20 84l4-4M80 24l4-4" stroke="currentColor" strokeWidth="1.5" />
    <rect x="35" y="40" width="34" height="16" rx="4" fill="currentColor" stroke="none" />
    <rect x="40" y="63" width="24" height="5" rx="2" fill="currentColor" opacity=".5" />
  </svg>;
}
export function StructuralSkeleton({ layout, label = "Загружаем данные…", metricLabels = [] }: {
  layout: SkeletonLayout; label?: string; metricLabels?: readonly string[];
}) {
  return <div className="mz-skeleton mz-structural-load" data-load-layout={layout}>
    <span className="mz-load-announcement" role="status">{label}</span>
    <div className="mz-load-content" aria-hidden="true">
      {(layout === "records" || layout === "compact-records") && <Surface className="mz-load-list">
        {Array.from({ length: layout === "records" ? 3 : 2 }, (_, index) => <RecordRow key={index} />)}
      </Surface>}
      {layout === "catalog" && <div className="mz-load-catalog">
        {[0, 1, 2].map(index => <Surface key={index} className="mz-load-offer"><Bar size="long" /><Bar size="value" /><Bar size="medium" /><Bar size="button" /></Surface>)}
      </div>}
      {layout === "detail" && <Surface className="mz-load-detail">
        <RecordRow />
        {[0, 1, 2].map(index => <div className="mz-load-fact" key={index}><Bar size="short" /><Bar size="medium" /></div>)}
      </Surface>}
      {layout === "subscription" && <Surface className="mz-load-subscription">
        <div className="mz-load-lines"><Bar size="badge" /><Bar size="value" /><Bar size="long" /><Bar size="medium" /><Bar size="button" /></div>
        <SubscriptionOutline />
      </Surface>}
      {layout === "metrics" && <div className="mz-load-metrics">
        {metricLabels.map(label => <Surface key={label} className="mz-load-metric"><span className="mz-load-metric-label">{label}</span><Bar size="value" /><Bar size="medium" /></Surface>)}
      </div>}
    </div>
  </div>;
}
