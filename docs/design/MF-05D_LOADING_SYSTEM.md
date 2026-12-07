# MF-05D — MZT Loading System (design proposal)

Baseline C2B accepted CI 47829576947. C3 accepted on CI 47832069244. Existing shared Skeleton wraps LoadingIndicator, web PageStatus uses Spinner, account LoadState and admin RequestState handle reads, root Suspense and auth guards use eager lightweight fallback; Living Action and Living Field already handle mutation/check pending. Do not replace protected BrandOpening/chronograph or duplicate execution feedback.

## Proposed variants

- **Quiet Load**: small inline indeterminate ring + meaningful context, stable slot; for isolated reads, no progress percentage or fake ETA.
- **Chronograph Load (reserve only)**: owner prefers structural skeletons for pages; independent full-page animation is not implemented. Existing BrandOpening after authentication and live subscription chronograph remain unchanged.
- **Structural Skeleton**: content-shaped neutral placeholder blocks matching real list, metric, record and detail layouts; no fake data/zero values, no animated gradient sweep across the whole screen; subtle low-amplitude local opacity only when appropriate.
- **Living Refresh**: retain safe existing data, compact refresh indication when actual background read occurs; stale/error distinct, no blanket page skeleton or disabling unrelated controls. No claim of freshness until success. Auth/permission sensitive data must still follow existing policies.

## Contract

Pending first load vs refetch vs error vs confirmed empty are distinct. Stable geometry G0, existing tokens only, one accessible status per scope; aria-busy when meaningful, decorative art hidden, no duplicated announcements. CSS-only animation, reduced motion and forced colors, no timers for fabricated progress; no minimum fake delay. No new dependency, preserve protected assets and performance budgets. Rich skeleton layouts stay in lazy modules; eager route fallback must not grow unnecessarily. Current client index budget margin tiny, verify build and all browser evidence. Suggested D1 shared lightweight contract + test, D2 contextual pilots, D3 refresh/error/width acceptance. Visual proposals require owner approval.

## Owner approval / D1 + D2A

Owner approved Quiet Load, Structural Skeleton and Living Refresh; rejected new standalone Cipher Load for now. Existing BrandOpening and live chronograph preserved. Dedicated lazy @vpn/ui/loading entry and CSS, no eager barrel change. Six layouts (records, compact records, catalog, detail, subscription, metrics) use existing tokens, no fake numeric values, no interactive placeholder, one status per skeleton and hidden decorative content. Quiet Load local reads, reserve-only refresh slot in successful admin list headers tied to actual isFetching and no error. First-load pilots: client subscription/catalog/list/order and admin list/recent users/dashboard metrics/detail; finance placeholder only with finance permission. Existing auth/root suspense fallback preserved; no changes to protected assets/styles. CSS-only motion, both reduced-motion paths, forced colors. Unit tests and catalog/subscription browser assertions added. D2B must validate broader layout widths, refresh idle/active/error and remaining local reads. CI pending.