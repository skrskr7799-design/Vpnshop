# MF-03A — MZT Format System: focused audit and proposed contract

Status: owner approved the five directions with local-time default in both applications and explicit protection of the existing client-dashboard chronograph; no runtime migration yet. Baseline 89e58c6, MF-02 automated acceptance green. Keep MZT identity, geometry, error/action semantics and bundle budgets. Format is presentation, never a source of authorization, billing or entitlement.

## Verified source audit (targeted, not full inventory)

| Source | Observed behavior | Review |
|---|---|---|
| packages/shared/src/money-display.ts and money-display.test.ts | Exact BigInt minor units, RUB/USD 2 decimals, XTR 0; unsupported/unsafe values return null; tests include negative subunit and huge integer | Preserve this implementation and tests; no FX or float conversion |
| apps/web/src/features/account/account.tsx | date uses ru-RU medium date + short time in implicit local zone; amount uses symbol; raw minor-unit fallback explicitly labelled | Shared format roles, explicit zone policy, validate date |
| apps/admin/src/views.tsx | valueText recognizes date-like strings by prefix, local toLocaleString includes seconds, generic number toLocaleString; finance uses currency code; audit and chat have local day/time helpers | Prefer semantic field roles, not regex guessing; retain exact audit timestamps and codes |
| apps/web/src/features/account/SupportPages.tsx | Local long day label used for grouping and short clock text | Shared zone-aware day key, same zone for date/time and grouping |
| apps/admin/src/actions.tsx and NotificationCenter.tsx | Local date-only, default date-time, short date-time variants | Map to deliberate roles |
| packages/ui/src/index.tsx | DataListHeader local number and PasskeyList local date-time | Shared narrow imports, no eager barrel growth |
| apps/web/src/features/account/CommercePages.tsx | Remaining days based on API serverTime and ceil of 86400000 ms; rounded average monthly amount; months shown as мес. | Preserve clock/rounding policy; explicitly mark average estimate; do not equate calendar month to 30 days |
| apps/admin/src/AdminWorkspace.tsx | Remaining days based on Date.now() and ceil of 86400000 ms | Review clock semantics with server data; do not silently replace policy |
| apps/web/src/features/account/language.ts | Explicit Russian count and genitive after до | Retain distinct grammatical roles and cover 0/1/2/5/11/21/22/25 |
| packages/shared/src/schemas/commerce.ts | trafficLimitBytes and trafficStrategy are null for current offers | No invented traffic limits or metering feature; formatter only for verified byte values |

## Design proposal

1. Exact Value: grouped digits, decimal comma, nonbreaking amount/unit, tabular numerals in metrics and numeric columns, natural wrap for long values; client symbol, admin currency code; RUB/USD fixed 2 decimals and XTR integer; unknown vs zero distinguished. Existing raw fallback not silently interpreted as major units. Average monthly estimate explicitly approximate, final total authoritative.
2. Temporal roles: record date-time (client minute, admin audit seconds), day label, short clock, compact date, machine-readable time element with ISO instant. Browser-local time is the default in both client and admin, including audit and finance. Owner revision: do not repeat UTC offsets in cards, tables or audit entries. Show the effective browser zone and current offset centrally in the existing admin profile area; record labels retain local time and applicable DST. Current offset is not a historical record offset. Keep UTC input labels for existing UTC range filters; no new timezone selector unless separately approved. No global zone preference or DB column in this stage. Keep API UTC instants; distinguish date-only calendar values from instants. Invalid/missing never display Invalid Date; visible dash and context as appropriate. Day key not localized display string. Relative labels supplement, never replace exact deadline in critical records.
3. Duration & Coverage: preserve existing entitlement and countdown algorithms until source-clock review; ceil of remaining 24-hour periods is not calendar-day arithmetic. Label days remaining separately from exact end instant. Months remain contract months. Expired/zero/unknown distinct. Never use visual display to extend or revoke access. The existing client-dashboard labyrinth chronograph is explicitly excluded from MF-03 migration: preserve its SVG, assets, geometry, animation, palette, dimensions, numeral placement, text and current countdown/coverage behavior. Do not replace it with the Duration concept mockup or alter its inputs through formatter migration. Other duration surfaces may be migrated independently.
4. Units: counts and bytes from actual data; decimal SI (kB/MB/GB) vs binary IEC (KiB/MiB/GiB) explicit, proposed Russian display МБ/ГБ for decimal and МиБ/ГиБ for binary; no automatic conversion for unknown unit. 0 bytes != missing != unlimited; unlimited only if explicit domain contract supports it. Precision compact vs detail; no network rate confusion.
5. Language: grammatical case-aware templates for devices, days, payments, messages and counts; not universal suffix guessing. Keep Russian UI and no automatic translation of IDs, keys, enum codes or raw technical identifiers.

## Planned implementation (after review)

A audit/contract and interactive concepts; B isolated pure format modules and tests (no dependencies, no broad barrel), preserve money API; C client migration by role; D admin migration with local-time default and numeric alignment; E central timezone context rather than per-record offsets; E shared UI/edge cases and lexical inventory/guard, tests for invalid values, huge integers, zero, DST/midnight, nonbreaking layout, 320–1920 widths, full visual evidence and existing bundle/CLS gates. No new settings, API, schema or payment integration unless separately approved. Distinguish presentation from server clock and money arithmetic. Full branch source inventory still pending; this pass reviewed the named files only. Manual visual and physical Safari remain release acceptance conditions.

## Owner-approved preservation rule

Do not modify the dashboard labyrinth/chronograph component, its assets, styles, or its rendering and countdown call site as part of MF-03. Verify preservation against baseline 89e58c6 during migration and acceptance. Any future change requires explicit owner approval. The Duration mockup is illustrative only. Local time means the browser's effective timezone, not the VPS timezone or a fixed offset; UTC API instants remain unchanged. No new timezone setting requested.

## MF-03B core API

Use narrow subpaths: @vpn/shared/format/number (formatInteger, exact integer parsing), /temporal (formatInstant, formatCalendarDate, instantDayKey, instantOffsetLabel), /language (formatCount with standalone/after-limit roles), /duration (formatDuration and explicit-reference remaining24HourDays), /units (formatBytes and exact formatByteCount). Existing @vpn/shared/money-display remains unchanged. Null is missing/invalid, not zero or unlimited. Timestamp inputs require explicit ISO offset/Z; date-only values use the separate calendar API. Offset labels are evaluated at the record instant. Precision 0–2 for rounded byte display, SI/IEC explicit. API stores no preferences and does not change transport values. No migration in B; original chronograph untouched. Existing UI owners choose role and contextual fallback in C/D/E. No global barrel export.

## MF-03C1 migration map

Account date adapter → record role (local); chat → day/clock and stable local day key; security session records → audit role (seconds, local); device count → shared grammar; tariff duration → compact month; checkout limit → exact integer and average explicitly approximate. Existing money API unchanged. Protected SubscriptionHero function retained byte-for-byte, no asset/style or countdown changes. Shared passkey and other shared components deferred to E. Verify browser local timezone and untouched ISO attribute. New CI required.

C1a: browser gate caught a common vertical shift of both pending confirmation controls in an offscreen measurement. Settle visible ready geometry and retain strict 1px gate with additional document/scroll evidence; no runtime change. See foundation log. CI pending.

## MF-03D1 migration map

Admin known record fields use local audit date/time with instant-specific offset, audit list clock-seconds with offset, chat day/clock with stable day key, notification compact timestamp, device date, important audience deadlines with offset, and exact integer metrics. Existing generic valueText date-like fallback remains for untyped records pending inventory; literal field and identifier paths remain raw. No change to money, command payloads, server or clock authority. Customer coverage invalid instant guard retains existing Date.now and ceil semantics. No protected chronograph changes. Full visual validation and remaining shared components in E.

## MF-03E1 — owner refinement

D1 per-record offset labels are superseded by clean local time labels and centralized browser zone/current offset in the existing admin profile area. No existing timezone selector located in current source; do not introduce a duplicate or change UTC filter contracts. Keep seconds in audit, exact API instants and timezone-aware day grouping. Shared PasskeyList now accepts an optional formatter, with both applications supplying their local temporal roles; preserve raw time attribute and compatibility. Remaining source inventory and final visual gate in E2.

## MF-03E2 acceptance candidate

Known admin temporal fields and direct date call sites use explicit roles; generic valueText no longer guesses timestamps from strings. Unknown strings are not silently converted; existing domain labels remain. Shared number/duration delegates for impact, warnings and loaded list count; finance exact values unchanged. Numeric table cells use tabular figures and desktop end alignment, no mobile restructure. CI lexical inventory on full checkout is evidence for final review, not exhaustive semantic proof. Protected baseline guard covers six exact blob hashes and the SubscriptionHero source fingerprint. Visual gate requested [visual-qa]; acceptance only after green and review of report, with manual visual/physical Safari remaining release gates.

E2a: full checkout inventory reviewed (119 files, 20 candidates). Preserve behavioral clock operations, exact money, protected hero, optional UI fallback and explicit decimal formatting. Notification day grouping uses shared local day key. Browser warning-duration assertion expects actual nonbreaking pairs; full visual CI repeated. Acceptance pending.
