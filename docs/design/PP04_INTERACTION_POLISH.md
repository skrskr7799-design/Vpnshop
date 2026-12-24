# PP-04 · Interaction Polish

Baseline ea57ad6fd3abad0a2850ffc64d913b282850e465: four CI workflows PASS. Reviewed eight representative 390px captures from exact artifact 17694589656. Scope storefront only, no design or business policy changes.

- Credential reveal: preserve native request exclusion and abort; keyboard focus moves to eye when the focused reveal button disappears after success, unless the user moved focus elsewhere. Manual hide restores focus after React commits, not via ad-hoc RAF; timeout returns focus only when the private area owned it. No new animation loop.
- Clipboard: preserve native disabled pending control, busy guard, actual success/denial and 1.5s feedback. Restore focus after pending only if it was lost to body; never override another active control. Eye toggle uses functional state to survive rapid repeated activation.
- QR: reserve the existing command slot for both labels without modifying protected QR markup, generator, sizing or disclosure permission.
- Browser: add delayed access response close/reopen, rapid duplicate request exclusion, actual keyboard focus handoff, rapid eye toggles, QR bounds and gated native clipboard success with pending lock and focus restore. All existing denial, secret storage, lifecycle and visual QA checks retained. One additional cancelled synthetic access request is included in the exact fixture count. No simulated payment or server policy.
- Operations Center, RM-06, hero, navigation, geometry, palette, API/database and shared motion policy untouched. No merge/release. Full CI, visual comparison and physical Safari remain pending.
