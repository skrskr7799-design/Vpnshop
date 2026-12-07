# MF-03A — MZT Format System: focused audit and proposed contract

Status: proposal for owner design review; no runtime migration. Baseline 89e58c6, MF-02 automated acceptance green. Keep MZT identity, geometry, error/action semantics and bundle budgets. Format is presentation, never a source of authorization, billing or entitlement.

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
2. Temporal roles: record date-time (client minute, admin audit seconds), day label, short clock, compact date, machine-readable time element with ISO instant. Client local zone, admin explicit UTC proposed for audit/finance (requires owner decision); other admin screens use a consistent declared zone. No global zone preference or DB column in this stage. Keep API UTC instants; distinguish date-only calendar values from instants. Invalid/missing never display Invalid Date; visible dash and context as appropriate. Day key not localized display string. Relative labels supplement, never replace exact deadline in critical records.
3. Duration & Coverage: preserve existing entitlement and countdown algorithms until source-clock review; ceil of remaining 24-hour periods is not calendar-day arithmetic. Label days remaining separately from exact end instant. Months remain contract months. Expired/zero/unknown distinct. Never use visual display to extend or revoke access.
4. Units: counts and bytes from actual data; decimal SI (kB/MB/GB) vs binary IEC (KiB/MiB/GiB) explicit, proposed Russian display МБ/ГБ for decimal and МиБ/ГиБ for binary; no automatic conversion for unknown unit. 0 bytes != missing != unlimited; unlimited only if explicit domain contract supports it. Precision compact vs detail; no network rate confusion.
5. Language: grammatical case-aware templates for devices, days, payments, messages and counts; not universal suffix guessing. Keep Russian UI and no automatic translation of IDs, keys, enum codes or raw technical identifiers.

## Planned implementation (after review)

A audit/contract and interactive concepts; B isolated pure format modules and tests (no dependencies, no broad barrel), preserve money API; C client migration by role; D admin migration with explicit timezone labels and numeric alignment; E shared UI/edge cases and lexical inventory/guard, tests for invalid values, huge integers, zero, DST/midnight, nonbreaking layout, 320–1920 widths, full visual evidence and existing bundle/CLS gates. No new settings, API, schema or payment integration unless separately approved. Distinguish presentation from server clock and money arithmetic. Full branch source inventory still pending; this pass reviewed the named files only. Manual visual and physical Safari remain release acceptance conditions.
