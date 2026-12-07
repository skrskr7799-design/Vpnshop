# MF-05C — Empty System design proposal (owner review)

Baseline B3B accepted CI 47819586074. Existing shared EmptyState is a Card with icon, title and children. Do not replace the source architecture or introduce another status registry. Source examples: CommercePages catalog and PageList; admin Table filtered/no records; AdminWorkspace Permit, journal permission and service observations. Catalog currently checks offers length without excluding error; when migrating, verify read errors do not imply true absence. Existing ErrorSignal remains owner of read failure, including stale data; Skeleton/LoadingIndicator remain owner of pending. No invented permissions, hidden data or retry rules.

## Proposed semantic variants

- **Quiet Empty** — successful confirmed empty list (support, history, records). Small semantic outline mark, concise title, optional context, existing relevant action only where allowed; compact inline G0 or normal card G0.
- **Search Empty** — successful query with filters/no matching rows. Search mark, distinguish absence from lack of records, existing reset/modify action only if available and wired. Do not claim global zero.
- **Restricted State** — explicit permission or product availability restriction, neutral/warning semantic indication depending on actual reason; existing back/link actions, no invitation to bypass permissions. Not a read error or empty dataset.
- **Observation Empty** — successful source response with no measurements, explicit no observations yet; do not say healthy or synthesize zeros. Retain contextual section.

## Visual rules

G0 existing 14px card / 8px dense when supported; do not introduce radius tokens. Existing matte palette, icons from current shared library until Atelier approved integration; no extra glow, no animated decoration, no arbitrary G2 cuts. Keep surrounding card, support layout, capsules and chronograph. Use icon only with textual meaning, no fake disabled controls or CTA without actual action. A simple icon frame and compact copy; no centered large illustration by default. Pending/error/not-found distinct; preserve current routing and permission semantics. If a page is empty after pagination, do not imply the entire collection is empty.

Review concept before runtime changes. Suggested pass C1 shared opt-in semantics and render tests, C2 real client/admin migrations and browser fixtures, C3 audit/responsive acceptance. No runtime changes in this proposal.

## Owner approval and C1 implementation

Owner approved all four variants and both densities, with two precise corrections: Restricted retains the shield/lock composition with a solid inner shield (no dashed stroke); Observation uses a recognizable monitor with empty measurement axes and a minus mark, no plotted data or numerical zeros. Quiet and Search retain approved geometry and details. Artwork uses existing semantic/surface tokens; no added palette. C1 extends existing EmptyState via explicit kind and density; legacy call sites unchanged, regular uses state artwork, compact uses existing icon (caller override supported in compact), children own all action/text content. Isolated empty-state.css import in both app entrypoints, protected style.css unchanged. No production call-site migration yet; C2 requires explicit successful read/permission evidence. Tests cover legacy compatibility, all eight kind/density combinations, two revised SVGs and caller-owned action. CI pending.

## C1 correction / C2A pilot

CI 47825149408 passed all build/unit/API/database/source guards but failed web first-route JS gzip budget (154263 / 153600 bytes). Rich state SVGs were reachable from the eager shared barrel. Restore the exact legacy barrel implementation; move semantic EmptyState implementation to @vpn/ui/empty, retaining the opt-in API and all approved SVGs. Load its CSS only with lazy CommercePages and AdminWorkspace, not in eager app entrypoints. Test legacy markup equality. No performance-budget relaxation. Pilot: successful empty catalog, successful empty owner PageList (page-specific wording after cursor; compact flag controls density), explicit denied permission, successful empty service observations. Existing error signals remain separate. Restricted and catalog browser fixtures added; no claim of measured improvement until CI. Generic admin tables and other state callers follow in C2B after pilot acceptance.
