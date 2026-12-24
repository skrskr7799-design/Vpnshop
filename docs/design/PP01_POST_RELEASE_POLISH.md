# PP-01 · Storefront post-release polish

Base v2.6.8 / 71fac18a0d416c62977130379e819537d04349f4. Owner reports live update successful. Scope: storefront, no Operations Center, API, database, palette or navigation redesign. No merge/release as part of this pass.

Evidence: owner screenshot of expanded credential area on iPhone; Toolchain run 51252136087 visual artifact 17630557048 (48 storefront screens × six widths, synthetic data). Inspected all 48 overview frames at both 320 and 390px (96 frames) as contact sheets, not a live authenticated journey or full-size review of all 288 images. Prior screenshot matrix omitted separate authorized QR/clipboard state. Observed cramped credential actions, automatic QR, duplicated divider, profile name wrapping to an isolated letter and refund label split at narrow widths. Existing floating deck intentionally overlays scrolling content; existing 90px + safe-area clearance retained, verify actual reachable actions rather than assuming a global padding fault.

Changes: icon-only eye/copy with 44px targets, native accessible labels, stable grid, honest clipboard feedback (no global primary override); QR explicitly generated/displayed, removed from DOM when closed; one-minute expiry and authorization retained, native parent closure clears credentials and aborts request; screenshot evidence uses synthetic fixtures. Compact dashboard uses a single separator. Narrow identity grants name more space; financial receipt timestamp facts use shared wide layout without hiding information.

Verification: browser regressions for masked/open QR, five widths, actual clipboard write and denial, native disclosure close/reopen, dashboard bottom clearance; existing whole-store smoke and visual matrix remain. Physical Safari, candidate visual review and CI pending. RM-06 and Operations Center work remain deferred.

Initial CI rejected an edit to protected account.css. Restored the exact base file and moved the scoped corrections to post-release-polish.css imported from account.tsx; no guard or protected fingerprint changed. Added visual matrix assertions for narrow identity and receipt facts; candidate evidence remains pending.

Corrective pass: RF-04B rejected the changed QR source slices. Moved the on-demand private disclosure component after ConnectionCard and retained the exact original QR SVG markup with local typed state. All three protected ConnectionPage slices match their original length and FNV-1a fingerprints; no guard/manifest modifications. CI still required.

PP-01 exact head 273b163d426967127946da6290e04a8eb322fd17: all four CI workflows passed. Reviewed all five credential-state images (360px) from Toolchain artifact 17680900650; mask, QR on demand and clipboard check visually confirmed on synthetic Chromium fixtures. Also reviewed 16 representative 390px pages/states for PP-02. Physical Safari remains open.
