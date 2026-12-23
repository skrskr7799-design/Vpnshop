# PP-02 · Visual Harmony

Baseline: PP-01 273b163d426967127946da6290e04a8eb322fd17, four workflows PASS. Owner approves next cohesive storefront pass. Operations Center and RM-06 remain deferred.

## Evidence and decisions
Review of all five PP-01 credential screenshots and sixteen 390px representative storefront states from artifact 17680900650 (dashboard, connection closed/open, plans, checkout, order/refund/list, subscription, notices, support/thread, profile/security/methods/verified/no-email). Static decorative framing competes with real controls: the dashboard link description has an inset filled rail, its status and support link have separate lines; the native open connection group repeats a framed summary and framed body; identity and preference sections use additional dividers and an inset notice. Preserve the outer surface, icons, selected states, text and action semantics. Use existing Foundation space tokens instead of decorative outlines. Keep the security dock rail, device contours, shared catalog/preview geometry, financial record boundaries, support composer, hero, navigation, palette and API untouched. Notice card paragraph relies on its existing record body spacing instead of an extra margin. No blanket rule removing borders.

## Candidate
Local storefront CSS only for visual changes. Dashboard transparent inner description/empty row and quiet footers; connection open group one surface, closed native trigger remains framed; profile groups use spacing and plain explanatory note; notice paragraphs use existing record spacing. Forced colors retains explicit disclosure boundary. Existing accessibility, all data and actions unchanged.
Extended existing six-width visual assertions for open group, dashboard and profile surfaces, added preference capture. Existing responsive/clipboard/QR/access/commerce tests remain. CI and candidate visual review pending. Physical Safari, full interactive audit and final release remain open. No merge or deployment.
