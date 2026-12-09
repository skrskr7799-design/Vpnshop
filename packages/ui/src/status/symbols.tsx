import type { StatusSymbol as SymbolName, StatusShieldVariant } from "./core";
import type { ComponentType } from "react";
import { ClockIcon, MessageSquareIcon, LoadingIcon, CircleCheckIcon, CirclePauseIcon, SearchIcon, CircleXIcon, LockIcon, HelpCircleIcon, WalletIcon, HourglassIcon, RefundIcon, FolderIcon, CirclePlusIcon, SendIcon, ArchiveIcon, RefreshIcon, AlertTriangleIcon, LayersIcon, CalendarIcon, LinkIcon, CircleMinusIcon, UserIcon, KeyIcon, MailIcon, MonitorIcon, ShieldIcon, PowerIcon, SettingsIcon, ShieldCheckIcon, ShieldXIcon, ShieldAlertIcon, type IconProps } from "../atelier";

/** Original MZT geometry retained for the historical Status Lab and the five explicitly preserved symbols. */
export const statusSymbolPaths = {
  "clock": "M12 3.5a8.5 8.5 0 1 1 0 17 8.5 8.5 0 0 1 0-17ZM12 7.2v5.1l3.4 2",
  "message": "M5 5.5h14a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-8l-5 4v-4H5a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2ZM7.5 10h9M7.5 13h5",
  "progress": "M12 3.5a8.5 8.5 0 1 1-8.2 10.8M3.5 9.6V5.1M3.5 9.6H8M12 7.4v4.8l3 1.8",
  "check": "M12 3.5a8.5 8.5 0 1 1 0 17 8.5 8.5 0 0 1 0-17ZM7.8 12.2l2.8 2.8 5.7-6",
  "pause": "M12 3.5a8.5 8.5 0 1 1 0 17 8.5 8.5 0 0 1 0-17ZM9.5 8.3v7.4M14.5 8.3v7.4",
  "search": "M10.6 4a6.6 6.6 0 1 1 0 13.2 6.6 6.6 0 0 1 0-13.2ZM15.4 15.4 20.4 20.4M8.2 10.6h4.8",
  "cancel": "M12 3.5a8.5 8.5 0 1 1 0 17 8.5 8.5 0 0 1 0-17ZM8.7 8.7l6.6 6.6M15.3 8.7l-6.6 6.6",
  "lock": "M6 10h12a1.5 1.5 0 0 1 1.5 1.5v7a1.5 1.5 0 0 1-1.5 1.5H6a1.5 1.5 0 0 1-1.5-1.5v-7A1.5 1.5 0 0 1 6 10ZM8 10V7a4 4 0 0 1 8 0v3M12 14v2",
  "unknown": "M12 3.5a8.5 8.5 0 1 1 0 17 8.5 8.5 0 0 1 0-17ZM9.5 9a2.5 2.5 0 0 1 5 .1c0 2-2.5 2-2.5 4M12 16.4v.1",
  "wallet": "M4 6h14v3M4 6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h15V9H4a1.5 1.5 0 0 1 0-3ZM19 12h2v5h-5a2.5 2.5 0 0 1 0-5h3M16 14.5h.1",
  "hourglass": "M6 4h12M6 20h12M7.5 4v4l4.5 4-4.5 4v4M16.5 4v4L12 12l4.5 4v4M9.5 18h5",
  "refund": "M9 5 4 10l5 5M4 10h10a5 5 0 0 1 0 10h-3",
  "folder": "M3.5 7h6l2 2H20a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 .5-1ZM3 10h18",
  "plus": "M12 3.5a8.5 8.5 0 1 1 0 17 8.5 8.5 0 0 1 0-17ZM12 8v8M8 12h8",
  "send": "M3.5 11 20.5 4l-6.8 17-3.4-7.3L3.5 11ZM10.3 13.7 20.5 4",
  "archive": "M4 4.5h16v4H4zM6 8.5v11h12v-11M9 12.5h6",
  "refresh": "M20 9a8 8 0 0 0-13.5-3L4 9M4 4.5V9h4.5M4 15a8 8 0 0 0 13.5 3L20 15M20 19.5V15h-4.5",
  "alert": "M12 4 21 20H3L12 4ZM12 9.5v4.5M12 17v.1",
  "layers": "M12 3.5 21 8.5 12 13.5 3 8.5 12 3.5ZM3.5 12.5l8.5 5 8.5-5M3.5 16.5l8.5 5 8.5-5",
  "calendar": "M5 6h14a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1ZM8 3.5v5M16 3.5v5M4 10h16M8.5 14h3M8.5 17h6",
  "link": "M9.5 14.5l5-5M8.5 16l-1 1a3.8 3.8 0 0 1-5.4-5.4l3.5-3.5a3.8 3.8 0 0 1 5.4 0M15.5 8l1-1a3.8 3.8 0 0 1 5.4 5.4l-3.5 3.5a3.8 3.8 0 0 1-5.4 0",
  "minus": "M12 3.5a8.5 8.5 0 1 1 0 17 8.5 8.5 0 0 1 0-17ZM8 12h8",
  "user": "M12 4a3.7 3.7 0 1 1 0 7.4A3.7 3.7 0 0 1 12 4ZM4.5 20v-1a7.5 7.5 0 0 1 15 0v1",
  "key": "M8 4a4.8 4.8 0 1 1 0 9.6A4.8 4.8 0 0 1 8 4ZM11.5 12 20 20M15 15.5l2.5-2.5M17.5 18l2.5-2.5",
  "mail": "M4 6h16v12H4zM4 6l8 7 8-7",
  "monitor": "M4 5h16v12H4zM12 17v3M8 20h8",
  "shield": "M12 3.5 20 7v5c0 4.5-3.5 7-8 9-4.5-2-8-4.5-8-9V7l8-3.5ZM8.5 12l2.5 2.5 4.5-5",
  "unplug": "M8 3.5v4M14 3.5v4M5 7.5h12v3a6 6 0 0 1-6 6v4M18 15l3 3M21 15l-3 3",
  "power": "M12 3.5v8M7 6a8 8 0 1 0 10 0",
  "settings": "M12 3.5 14.2 6l3.3-.2.9 3.2 2.6 2-1.1 3.1-3 .9-1.5 3-3.4-1-3.4 1-1.5-3-3-.9L3 11l2.6-2 .9-3.2L9.8 6 12 3.5ZM12 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6",
  "priorityLow": "M4 19v-4M9.3 19v-.2M14.7 19v-.2M20 19v-.2",
  "priorityNormal": "M4 19v-4M9.3 19v-8M14.7 19v-.2M20 19v-.2",
  "priorityHigh": "M4 19v-4M9.3 19v-8M14.7 19V7M20 19v-.2",
  "priorityUrgent": "M4 19v-4M9.3 19v-8M14.7 19V7M20 19V3"
} as const satisfies Record<SymbolName, string>;

// Approved Q01–Q34. Only these named families are reachable from the status renderer.
const statusGlyphs: Readonly<Partial<Record<SymbolName, ComponentType<IconProps>>>> = {
  clock: ClockIcon,
  message: MessageSquareIcon,
  progress: LoadingIcon,
  check: CircleCheckIcon,
  pause: CirclePauseIcon,
  search: SearchIcon,
  cancel: CircleXIcon,
  lock: LockIcon,
  unknown: HelpCircleIcon,
  wallet: WalletIcon,
  hourglass: HourglassIcon,
  refund: RefundIcon,
  folder: FolderIcon,
  plus: CirclePlusIcon,
  send: SendIcon,
  archive: ArchiveIcon,
  refresh: RefreshIcon,
  alert: AlertTriangleIcon,
  layers: LayersIcon,
  calendar: CalendarIcon,
  link: LinkIcon,
  minus: CircleMinusIcon,
  user: UserIcon,
  key: KeyIcon,
  mail: MailIcon,
  monitor: MonitorIcon,
  shield: ShieldIcon,
  power: PowerIcon,
  settings: SettingsIcon,
};
const shieldGlyphs = { check: ShieldCheckIcon, x: ShieldXIcon, alert: ShieldAlertIcon } satisfies Record<StatusShieldVariant, ComponentType<IconProps>>;
export function StatusSymbol({ symbol, size = 16, shieldVariant }: { symbol: SymbolName; size?: 14 | 16 | 20; shieldVariant?: StatusShieldVariant }) {
  const Glyph = symbol === "shield" && shieldVariant ? shieldGlyphs[shieldVariant] : statusGlyphs[symbol];
  if (Glyph) return <Glyph className="mz-semantic-status__symbol" size={size} weight="regular" aria-hidden="true" focusable="false"/>;
  return <svg className="mz-semantic-status__symbol" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d={statusSymbolPaths[symbol]} /></svg>;
}
