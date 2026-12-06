# MF-02D3A — Action placement review and preservation map

Owner explicitly requested review of existing capsules, support and action placements before further migration. Baseline D2 858c2b4. D1 CI passed; D2 CI was still running at initial review. Do not treat CI success as design approval. D2 support pilot is withdrawn: web/admin support use original CommandDock rail with original icons, values, panel ordering and content. Shared Portal appearance, unit tests, and shared semantic contract remain available. D1 unified pagination stays unchanged in this pass; review density in visual acceptance. No new production Portal placements until owner reviews screen-specific mockups.

## Distinct UI responsibilities

- Tabs/SectionCapsule: persistent selection of sections. Desktop tablist, mobile capsule, animated indicator and existing overflow sheet. Keep state, hashes, keyboard, selection and permissions. Overflow "Другие разделы" is navigation, never a menu of mutations.
- CommandDock rail: compact disclosure of current values and local panels. Preserve existing support and account/staff security designs, including active indicator, custom SVG/status symbols and lock behavior.
- ActionRail/Cluster: independent adjacent native controls, not a selected tab. Only group genuinely related utilities; no forced wrap around every button.
- Portal: optional context-bound collection of actions, distinct from navigation. Open by explicit named trigger if useful. Reuse CommandDock/disclosure primitives, avoid duplicates, preserve native keyboard/focus and actual command lifecycle. In-flow Portal available as a library variant; overlay/sheet not implemented. A portal with one or two commands is usually unnecessary. Do not hide current state, required next steps, active/ambiguous operation, or recovery in a closed menu. No global "everything" menu on customer hero by default.
- Confirmation Bridge / Impact Preview / Living Action: later E/F stages, independent of where action is triggered. No policy change implied by appearance.

## Reviewed source surface map

Targeted review of actual AdminWorkspace, actions, views, Audiences, NotificationCenter, StaffPasskeys, command forms, account shell, commerce, connection, support, notices, security, auth capsule and shared Tabs/SectionCapsule/CommandDock. This is a screen/function inventory, not exhaustive AST/dataflow of all individual buttons; before each migration audit exact permissions, object identity, active/pending state, hidden form lifetime and test cases. All placements below are proposals except restoration and preservation decisions.

| Area / source | Existing | Decision / candidate |
|---|---|---|
| Admin customer detail / CustomerDetails | Tabs capsule: overview, subscription, devices, finance (permission), security, contact, journal; finance/contact/journal overflow | Preserve all seven sections, hash selection, responsive navigation and existing overflow. No extra global portal or second three-dots near capsule. |
| Customer overview / AccessActions account | manual activation (conditional), block/restore login | Keep visible contextual actions; small set, no Portal. |
| Customer subscription / AccessActions subscription | link policy, hold/release, reconcile, binding review, extend/shorten, device limit, compensation, each conditional | Best candidate for local grouped Portal in subscription section. Show subscription state, current hold/review and important primary action outside; avoid moving live recovery; group adjustment/access/reconciliation only where eligible. No invented tariff/balance edit. Preserve each existing permission and version/target. |
| Customer devices / PanelAccessActions | rotate/recheck/reset budget, unlink one/all, active operation restrictions | Preserve current operation, review, count and primary affordance visible. Consider local extra actions only if >2 and safe. Single row action remains small native disclosure; unlink-all stays separate. |
| Customer finance/contact/journal | order links, support/notices, service message, job/audit links | Links remain navigation; existing service message stays local, no generic money action. |
| Customer security / CustomerCredentials | credential methods, set password/reset email, sessions | Keep methods and session controls local, protected confirmation unchanged; no generic Portal wrapping one-time results. |
| Admin services / Operations | current health, freshness, availability, integration config, diagnostic disclosures, inventory/access history links | Preserve operational status and current layout; diagnostic disclosure remains, links stay links. No fake restart/configure integration action. |
| Services settings / SettingsDetail | Tabs capsule: registration, MZT names, access, warning thresholds | Preserve four sections and existing controls; each has few/zero actions; no Portal required. Settings forms/step-up stay in own section. |
| Admin inventory / Inventory and findings | start/stop scan, apply/cancel adoption, recheck/accept specific profile | Visible start/stop, progress and reconciliation; contextual Portal only if multiple eligible secondary actions on same finding, no mass action hiding or changing targets. |
| Support web/admin / SupportThread, SupportActions, SupportDetail | compact CommandDock rail, native choices, message composer, admin details disclosure | Restore exact pre-D2 rail. Preserve outer details, composer, statuses, and prior design. Do not introduce Portal. |
| Account and staff self security / SecurityPage, OwnSessions | dedicated CommandDock rail; staff TOTP setup/recovery-code lock | Preserve rail, locks and one-time output; no Portal. |
| Admin staff detail / StaffActions | profile/role/status/password/TOTP/session actions, conditional approval | Candidate for local grouped secondary actions (profile/access, authentication, sessions); keep pending reset approval and security state explicit; no change to step-up or visibility. Staff create/invite remain direct. |
| Admin plans / PlanActions | draft edit, publish/schedule/cancel, individual and all offer retirement | Main lifecycle actions visible, current scheduled publication visible; local secondary grouping candidate only; confirmation previews protected. |
| Admin orders/finance / OrderActions, Refunds, OrderDetails | reconciliation, reservation/approval of refunds, finance navigation | Keep financial actions visible in their section; no inline confirmation or generic portal; actual before/after and version in E. |
| Admin audiences / Audiences | segment CRUD, preview/apply, active locks, page navigation | Preserve preview workflow and active state, no Portal hiding mass operation; cluster pagination only if useful. |
| Admin registrations/jobs/audit/list tables | filters, row links, selected explicit actions; read-only audit | No portal for read-only or single-action rows. Multi-action row candidate only after identity/permission review; not blanket menu every row. |
| Admin notification center / NotificationCenter | dialog, mark read, pagination, refresh | Preserve dialog; cluster related pagination optionally, not Portal. |
| Web overview/subscription/plans/orders / CommercePages | main subscription CTA, checkout, payment, order details | Primary stays visible; checkout and payment keep dedicated flows. Hybrid only with real related utility, not invented copy/menu. |
| Web connection / ConnectionPage | platform selector, setup guide, subscription link rotate, registered devices, per-device ellipsis with one unlink | Preserve platform capsule/guide. Existing single-action disclosure is sufficient; do not add Portal for one item. Bridge candidate only after review of actual device operation semantics and recovery. |
| Web account shell/profile/notices/auth | navigation, profile/preferences, notices, auth mode capsule | Keep navigation, login/register capsule, independent fields and current flows. No generic Portal. |

## D3 follow-up gates

1. Restore support rail in both callers now; retain SSR coverage for library Portal and browser focus/Escape coverage for original rail. Add regression assertions so support does not silently adopt Portal.
2. Owner review of customer subscription and staff grouping mockups in actual context (existing capsule above content). Consider whether ordinary disclosure grouping suffices before selecting Portal. Keep explicit actions that are already clear; choose few pilots, no global migration.
3. Before overlay/sheet implementation: define active-command ownership, no lost drafts/keys/one-time results, close/open and focus restoration, scroll and resize, no nested modal conflicts. Existing navigation overflow sheet stays independent.
4. Then E/F shared confirmations and execution; retain server policy, no UI-side authorization, no retry changes until separate protocol review.

## Design Preservation / Evidence of improvement

Owner decision: preserve a previously approved design by default, but replace it when a new solution demonstrably improves the whole screen. Neither old nor new has priority merely because of age. Compare the same data, roles, viewport and tasks: discoverability, navigation clarity, density, number of steps, accessible focus, responsive behavior, current/unknown outcomes and design coherence. A green CI is necessary but not visual acceptance. Record the rationale, retain a reversible migration, and require screen-specific visual acceptance before broad adoption. No duplication of capsule navigation or command policy.

### D3B pilot

Subscription local entry groups only link policy, shortening and device limit. Keep extension, compensation, hold/release, reconciliation and binding review visible. Preserve capsule and existing role and eligibility conditions. Use shared ActionPortal with original CommandDock panels, no nested modal layer. Existing active command locks outer entry and internal switch; existing route/tab lifetime and replay limitations remain. This is a reversible pilot pending visual acceptance, not a mandate for staff or plans.

### D3C implementation

Staff uses three independent native Disclosure groups (account, authentication, access) plus technical read-only group. Existing role/state/permission constraints preserved; pending approval commands and links stay visible. No Portal here. Plan publication/activation and draft editing use hybrid rail with full text native disclosures; history stays intact, schedule and sales management separate. No extra menu for one offer retirement. Review real screenshots before wider adoption. Lock only scopes active command disclosure and group, not navigation or server policy.

### D3D refinement

Owner explicitly selected short “Опубликовать” and icon-only edit in the tariff Hybrid Cluster. Full edit label retained as accessible name and native tooltip, full publication command title retained in dialog. 48px trigger, full-width forms, existing history/schedule/sales preserved. All other approved placement decisions unchanged; no blanket migration. Shared source guard records intentional native auth button exceptions and administrative operation presentation coverage.
