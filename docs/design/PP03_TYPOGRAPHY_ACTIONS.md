# PP-03 · Typography & Actions

Baseline 7a646210fb7369a28b04d4e9c5807e23242368ae, four workflows PASS. Scope customer storefront only. Evidence: 18 representative 390px viewport screenshots from exact PP-02 artifact 17690106971. Checkout total competes with ordinary facts; dashboard has two filled actions; order name and price need safe wrapping; connection instructions, preference descriptions and notice text benefit from consistent line height.

## Decisions
- Checkout total remains the first existing RecordFacts pair; larger type, tabular numeric contract retained; exact amount, duration, optional monthly estimate and savings remain unchanged.
- Dashboard hero retains its primary action and exact protected source. Link disclosure uses the secondary variant on both routes, retaining block size, native button and focus/authorization semantics. This deliberately changes the former compact primary presentation, not the global palette.
- Order summary title and price wrap as separate flex items; payment remains the prominent action and support is quiet only when a payment channel is available and the order permits starting payment. Otherwise support remains secondary. No change to payment execution, retries or permissions.
- Local line-height improvements for existing guide, connection descriptions, preferences and notices. Catalog and admin offer preview share their existing component unchanged. No changes to protected hero/QR/geometry, global tokens, navigation, Operations Center, API/database.
- Preserve existing visual QA assertions, add checks for actual checkout amount hierarchy, action roles, dashboard secondary disclosure and order name/price layout at all existing widths; capture checkout. Candidate CI and visual comparison pending. Physical Safari and RM-06 remain open. No merge/release.

PP-04 interaction work must follow exact-head green CI and candidate visual review.

## Corrective pass
Toolchain run 51400274208 stopped at the Record Source Guard (`Checkout must use shared Facts`): the additional class attribute interrupted the exact source anchor, although RecordFacts remained in use. Restored the original JSX invocation and scoped the CSS and visual test to the existing checkout dialog and shared facts class. No guard or acceptance criterion changed. The exact failing predicate now passes by source inspection; full CI and visual acceptance remain pending.

Exact corrected PP-03 head ea57ad6fd3abad0a2850ffc64d913b282850e465: all four workflows PASS. Reviewed eight 390px viewport images from artifact 17694589656: dashboard, checkout single/multi, order/refunds, verified profile, connection and unread notice. Checkout hierarchy and dashboard secondary action visible; expanded connection body is below the captured viewport. Physical Safari remains open.
