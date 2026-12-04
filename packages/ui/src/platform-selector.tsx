/** MZT platform glyphs combine a recognizable OS mark with the device silhouette. */
const platformItems = [
  { value: "ios", label: "iOS", device: "phone", brand: "apple" },
  { value: "android", label: "Android", device: "phone", brand: "android" },
  { value: "windows", label: "Windows", device: "laptop", brand: "windows" },
  { value: "mac", label: "macOS", device: "laptop", brand: "apple" },
  { value: "androidTv", label: "Android TV", device: "tv", brand: "android" },
  { value: "appleTv", label: "Apple TV", device: "tv", brand: "apple" },
] as const;
export type PlatformChoice = (typeof platformItems)[number]["value"];
type PlatformItem = (typeof platformItems)[number];

export function PlatformIcon({ platform }: { platform: PlatformChoice }) {
  const item: PlatformItem = platformItems.find(entry => entry.value === platform)!;
  return <svg className="mz-platform-icon" viewBox="0 0 48 42" width="44" height="39" aria-hidden="true" focusable="false">
    <g fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
      {item.device === "phone" ? <>
        <rect x="12" y="2" width="24" height="37" rx="5" /><path d="M20 6h8M21 35h6" />
      </> : item.device === "laptop" ? <>
        <rect x="5" y="5" width="38" height="27" rx="3" /><path d="M5 32l-3 5h44l-3-5M20 34h8" />
      </> : <>
        <rect x="3" y="3" width="42" height="29" rx="4" /><path d="M15 38h18M24 32v6" />
      </>}
    </g>
    <g transform={item.device === "phone" ? "translate(16 12) scale(.67)" : "translate(16 9) scale(.67)"} fill="currentColor">
      {item.brand === "apple" ? <path d="M17.05 12.3c-.03-2.04.97-3.6 3-4.76-1.12-1.66-2.82-2.57-5.05-2.74-1.83-.14-3.83 1.07-4.57 1.07-.78 0-2.56-1.02-3.96-1.02C3.57 4.9.5 7.17.5 11.79c0 1.36.25 2.77.75 4.23C1.92 17.94 4.34 22.65 6.87 22.57c1.32-.03 2.25-.94 3.96-.94 1.66 0 2.48.94 3.95.94 2.55-.04 4.74-4.32 5.38-6.25-3.43-1.62-3.11-3.92-3.11-4.02ZM14.04 3c1.4-1.66 1.27-3.17 1.23-3.7-1.24.07-2.66.84-3.47 1.79-.9 1.02-1.42 2.27-1.31 3.61 1.34.1 2.56-.59 3.55-1.7Z" />
        : item.brand === "android" ? <>
          <path fillRule="evenodd" d="M2 17a10 10 0 0 1 20 0v2H2Zm5.5-3.1a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2Zm9 0a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2Z" />
          <path d="m5 5 3 5m11-5-3 5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
        </> : <path d="M1 4l10-1.5V11H1zM13 2l10-1.5V11H13zM1 13h10v8.5L1 20zM13 13h10v10l-10-1.5z" />}
    </g>
  </svg>;
}

/** One controlled, two-axis selector. An undetected/other device is represented by null. */
export function PlatformSelector({ value, onChange, label = "Платформа", controls }: {
  value: PlatformChoice | null; onChange: (value: PlatformChoice) => void; label?: string; controls?: string;
}) {
  const index = platformItems.findIndex(item => item.value === value);
  return <div className="mz-platform-selector" role="group" aria-label={label}>
    <span className="mz-platform-indicator" aria-hidden="true" data-visible={index >= 0}
      style={{ transform: "translate(" + (Math.max(0, index) % 3) * 100 + "%," + Math.floor(Math.max(0, index) / 3) * 100 + "%)" }} />
    {platformItems.map(item => <button key={item.value} type="button" className="mz-platform-option"
      data-platform={item.value} aria-pressed={value === item.value} aria-controls={controls} onClick={() => onChange(item.value)}>
      <PlatformIcon platform={item.value} />
      <span className="mz-platform-label">{item.label}</span>
      <span className="mz-platform-mark" aria-hidden="true" />
    </button>)}
  </div>;
}
