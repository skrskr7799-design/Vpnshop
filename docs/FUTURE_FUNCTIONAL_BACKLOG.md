# MZT / VPNShop — Functional ideas backlog
Recorded 2026-12-04. Owner asked to retain ideas for later discussion, not to approve implementation, version allocation, or scope. Current published v2.0.3; v2.1.0 Identity & Awareness in separate working branch. Visual feedback will be collected and addressed together after functional development. Do not modify main or active implementation to add these ideas.

| Idea | Proposed value and boundary | Initial priority (not approved) |
|---|---|---|
| MZT Automations | Renewal reminders at configurable intervals, welcome messages, return after expiry, unfinished checkout; reuse existing audiences/notices, durable dedup, current subscription state, opt-in for marketing and separation of essential notices. No automatic money movements. | Very high |
| MZT Promotions | Percent/fixed discounts, expiry, usage limits, eligibility by offer/audience/customer; immutable checkout snapshot, reservation/release for expired orders, transactional concurrency and financial invariants. | High |
| MZT Diagnostics | User-initiated check of entitlement, panel profile, link eligibility and registered device limit; optional minimal diagnostic attachment to support after user review. No tunnel claim, link storage or VPN traffic logs. | High |
| MZT Service Status | Real observations, maintenance/incident publication, component impact and updates; unknown/stale distinct from healthy, measured uptime only, link existing compensation preview/confirmation. | High |
| MZT Insights | Commercial analytics: renewal/cohorts, churn, conversion, actual ledger revenue, average order, popular tariffs, upcoming expiries, campaign outcomes; explicit denominators/currency, no third-party tracking. | Above average |
| Trial subscriptions | Bounded eligibility, anti-abuse, existing grants and panel source of truth. | High |
| Referrals | Invite attribution, abuse prevention, rewards only after verified qualifying conditions. | High |
| Support reply templates | Reusable responses, staff edits before sending, existing reply permission. | High |
| Internal customer notes | Authorized private staff notes, audit, data minimization, never leak to customers. | High |
| Saved filters / favorite customers | Per-employee saved views, same RBAC. | Medium |
| Gift subscriptions | Explicit beneficiary and payment/claim semantics; no premature provisioning. | Medium |
| PWA | Installability and careful private-data cache/logout policy; no caching secrets. | Medium |
| Security center | Login history and security alerts using minimized existing authentication metadata; no VPN logs. | Medium |
| Staff tasks | Internal assignments and workflow, not duplication of support. | Later |
| Automatic renewal charges | Only after provider mandates, consent, cancellation, idempotency and reconciliation are reviewed. | Later |
| Monetary wallet/balance | Separate accounting design, liabilities, refunds and reconciliation; do not conflate with subscription days. | Later |

Tentative grouping only: v2.2.0 Intelligence (automations, diagnostics, incidents and support tooling), v2.3.0 Growth (promotions, trials, referrals, analytics). No version or prioritization committed by owner. Existing MZT design lock, Remnawave authority, privacy, finance, release and security rules apply. Revisit after review of Codex v2.1.0 and before new implementation.
