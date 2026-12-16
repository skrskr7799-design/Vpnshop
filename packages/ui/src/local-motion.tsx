/** A bounded local waiting cue, not a progress or completion indicator. */
function LocalDots({ active = true }: { active?: boolean }) {
  return <svg className="mz-local-dots" data-local-active={active} viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true" focusable="false">
    <circle cx="4" cy="12" r="2.4" /><circle cx="12" cy="12" r="2.4" /><circle cx="20" cy="12" r="2.4" />
  </svg>;
}
export function LocalQuietLoad({ label = "Загрузка…" }: { label?: string }) {
  return <span className="mz-quiet-load" role="status"><LocalDots />{label}</span>;
}
/** The caller supplies actual request state. Reserve space without announcing an inactive request. */
export function LocalLivingRefresh({ active, label = "Обновляем данные…" }: { active: boolean; label?: string }) {
  return <span className="mz-living-refresh" data-refresh-active={active} role="status">
    <span className="mz-refresh-reserve" aria-hidden="true"><LocalDots active={false} />{label}</span>
    {active && <span className="mz-refresh-current"><LocalDots />{label}</span>}
  </span>;
}
