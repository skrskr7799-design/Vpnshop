# MZT CLI Experience & Lifecycle — master plan

Status: **PLANNING / implementation deferred**. Recorded 2026-12-13 following owner discussion. Baseline: published VPNShop v2.5.0, `5d4f2e75d7e6fb9660138f23518cd1f311e3be6c`. This is a documentation-only planning branch, not authorization to implement, merge, release or deploy. Next active project: standalone MZT Runtime Profiler; admin integration is explicitly deferred pending a separate usefulness/cost/security discussion.

## 1. Objective and scope

Make the existing VPNShop host CLI a coherent, predictable infrastructure tool: fewer redundant manual operations, transparent plans and outcomes, safe recovery, professional terminal presentation and reliable noninteractive use. Keep the existing Python implementation initially; no rewrite in Go solely for appearance. The CLI remains an on-demand tool, not a daemon. No new permanent runtime services, database tables, Redis, remote management channel or mandatory Profiler dependency.

Preserve the current commands, flags, exit-code meanings, host privileges, deployment roles and installed launcher entrypoint. New commands and flags below are proposals until their contracts are reviewed. Separate operational semantics from presentation; do not redesign authentication, payment, fulfillment, monitoring or deployment architecture to make terminal output attractive. Preserve Runtime Efficiency (RTE-01..08 and 07A), including MZT Probe, transactional wake hints, fallback scheduling, Billing admission and monitoring sentinel semantics.

## 2. Sources and baseline inventory

- [Current CLI](https://github.com/skrskr7799-design/Vpnshop/blob/5d4f2e75d7e6fb9660138f23518cd1f311e3be6c/ops/scripts/vpnshop_cli.py) (2801 lines), [operations](https://github.com/skrskr7799-design/Vpnshop/blob/5d4f2e75d7e6fb9660138f23518cd1f311e3be6c/docs/V2_OPERATIONS.md), [preflight](https://github.com/skrskr7799-design/Vpnshop/blob/5d4f2e75d7e6fb9660138f23518cd1f311e3be6c/ops/scripts/preflight.py), [release process](https://github.com/skrskr7799-design/Vpnshop/blob/5d4f2e75d7e6fb9660138f23518cd1f311e3be6c/docs/RELEASE_PROCESS.md).
- [RTE-07A/08 integrated evidence](https://github.com/skrskr7799-design/Vpnshop/blob/5d4f2e75d7e6fb9660138f23518cd1f311e3be6c/docs/V2_RTE08_INTEGRATED.md).
- [Agreed operational review: TECH-12C-CLI, TECH-10, TECH-11](https://github.com/skrskr7799-design/Vpnshop/blob/e1e558f79d4d495375385f4b5de4b81c98a10f70/docs/V2_OPERATIONAL_REVIEW.md). This historical revision is not merged into the baseline; use it as a requirements source, not as production code. Preserve its original scope boundaries and IDs. TECH-10/11 remain deferred.
- Earlier FIX-001/002: legible progress and explicit confirmations with understandable expected input. Some progress/confirmation improvements are already present; audit remaining gaps rather than declaring them absent. Earlier `work/cli-reliability-01` has no commits ahead of current main and is 46 behind at documentation time; do not reuse it blindly.

Existing command families from parser:
| Family | Commands |
|---|---|
| Discovery | version, help, status, doctor |
| Release | install VERSION, update VERSION/latest, rollback, recover [--cancel] |
| Lifecycle | up, down, restart [service] |
| Configuration | configure [--draft-only], config show/check/diff/history/apply/rollback |
| Data | backup, restore BACKUP, restore-finish ID |
| Owner operations | admin list/bootstrap/recover |
| Bounded Docker inspection | compose ps/top/images/port/config --services |

Existing `--sha256`, `--attest`, `--github-token-file`, `--dry-run`, `--yes`, `--order` and owner recovery options keep their security semantics. Do not expose new unrestricted Compose commands. The exact parser, stdout/stderr, exit codes, prompt behavior, timeouts, files, state changes and role applicability must be captured in CLI-01 before modifying them.

## 3. Lifecycle reliability: no redundant manual up

### Confirmed state, not a new defect

The v2.4.1 installed launcher ran update with its own old code, copied the v2.5.0 launcher at the end and did not reconcile an unchanged-history monitoring view. Therefore the first v2.4.1 → v2.5.0 transition explicitly requires `vpnshop up` and `Reconcile monitoring view · OK`. Do not remove that instruction from historical upgrade documentation.

The v2.5.0 `Deployment.resume_update` (around lines 1742–1790) **already** reconciles the selected monitoring view for Single/Core after checking migration compatibility and before Compose reconciliation, readiness, CLI copy and successful completion. Both update and rollback use this path; recovery reuses the pending intent. Edge has no local PostgreSQL. Repeat up checks definition equality and does not replace a matching view. Do not add a second unconditional up to every update or claim the current launcher lacks this logic.

### Future contract (CLI-04)

A supported successful lifecycle operation must leave its declared target state verified without a routine follow-up up. Installation is a distinct case: intentionally saved draft/prerequisite setup may require the explicit first up; do not auto-start an installation that the owner only configured. Down remains a deliberate stopped state. Status/doctor/version/help/config show/check/diff/history never auto-start, repair, apply draft, pull images or change state. Diagnostic discovery can recommend an explicit recovery action.

- Audit cross-generation execution: installed launcher version versus selected release version; update from prior launchers, rollback installing older launcher code, recovery after pointer switch, crash before/after CLI copy, same-version repair, upgrade after downgrade. Distinguish release version, launcher ABI/schema and actual applied state in version/status.
- Investigate a versioned, authenticated launcher compatibility/handoff or release-declared postcondition mechanism. No arbitrary release hook, untrusted script execution, early replacement of the installed CLI, bypass of archive checksum/provenance, or incompatible pending journal. Select design only after review of supported old launchers; a historical binary cannot be retroactively fixed. For unsupported source versions, keep an explicit documented compatibility step or verified prerequisite update rather than falsely promise one-command operation.
- One shared orchestration contract for update/rollback/recover and relevant config operations: resolve verified target and applied configuration; check identity, prerequisites, history and resources; obtain approved artifacts; preserve backup/writer-drain rules; reconcile role-appropriate state; validate actual DB view/permissions/sentinel, topology, runtime readiness and listener where applicable; record successful state, finish journal and retain rollback points. Do not run migrations or restart DB merely to reconcile an unchanged view. Verify exact order per operation instead of mechanically using one sequence.
- Recovery must be idempotent and phase-aware, including lock timeout, failed view verification, image failure, service readiness timeout, interruption before/after pointer/CLI changes, disk full, missing secret and partial rollback. Preserve existing recover/cancel/restore-review constraints. Never clear pending or report success on incomplete required postconditions. If a committed change has a separate noncritical follow-up failure, report it accurately, not as an unqualified rollback.
- Up/start: show desired versus actual role-aware services and no-op/skipped stages; ensure an intentional up starts stopped deployment, but avoid unnecessary recreation/restarts where state is already correct. Respect draft versus applied config. Do not create a new always-on reconciliation loop.
- Read-only monitoring verification in doctor is a proposed check: compare selected definition, required privileges/security barrier and missing-observation semantics without DDL; if insufficient permissions or history, report NOT CHECKED. Consider a bounded explicit targeted reconciliation command only if there is a proven operator need not covered by current lifecycle; no doctor --fix catch-all.
- Dry-run audit: current same-version branch calls retain(staged, tag) before the dry-run return. Review actual effect and ensure the future read-only plan has no persistent deployment mutations (temporary authenticated downloads allowed). Do not claim a confirmed destructive effect without reproducing it. Never retain a candidate, write journal, pull images, change DB or reconcile services as a side effect of dry-run. Revalidate plan at execution; stale plans cannot authorize changes.
- Plan output: current/target SHA, verified trust mode, changed/reused images, schema and DB image impact, affected services, expected interruptions, backup required/recommended, free-space needs, rollback eligibility (not a guarantee), split ordering, pending state, postconditions and explicit next action. Same-version updates must distinguish already current from actual drift; do not silently repair via update unless defined and confirmed.

Acceptance: published v2.4.1 compatibility path documented and tested; published v2.5.0 → future candidate and rollback/re-upgrade with exact supported launcher revisions; no manual up for supported newer successful updates/recovery; view hash, owner, permissions, security barrier, sentinel and idempotence checked in actual PostgreSQL; same DB volume/identity/history, no unexpected restarts, valid pending on failure, correct Edge skip. Include Single/Core and split tests; independent reverse compatibility only when separately proven. Preserve historical P1017/vp down observations without declaring them fixed.

## 4. CLI-01 — audit and contracts (P0)

Inventory all commands including nested admin/config, arguments and help; identify read-only vs mutating, prerequisites, locks, config/source of truth, terminal interactions, exit codes, actual failure handling and observability. Document where historical FIX-001/002 have already been implemented. Build scenario matrix for new install, configured stopped/running, disabled services, pending operations, old launchers and partial failures. Capture sanitized actual terminal transcripts and timing; no secrets or client data. Inspect current tests/workflows and packaging of the standalone launcher; preserve old package compatibility. Deliver contract table, source references, gap list with evidence/classification and agreed scope. No broad rewrite in this stage.

## 5. CLI-02 — Terminal Design System (P1)

Create a small presentation layer independent of orchestration. Proposed palette: violet for MZT branding/active stage, neutral for context, green for confirmed success, amber for actionable warning, red for failure. Text/symbol carries meaning independent of color. Shared components: heading, key/value, compact table, section, diagnostic row, status marker, progress stage, warning/error, plan/diff, confirmation, summary and next-step. Use real content, not decorative ASCII banners or nested boxes that dominate small terminals. Example (illustrative, not current output):

    MZT / VPNShop                         v2.5.0
    Deployment   Single / Small
    Configuration applied · draft unchanged
    SERVICES
    ✓ PostgreSQL       Healthy
    ✓ Public API       Ready
    ✓ Admin API        Ready
    · Billing          Dormant (no admitted providers/history)
    External access    Not checked

Renderer must handle 40/60/80/120 columns, narrow mobile SSH, plain terminals, Unicode width, ASCII fallback, NO_COLOR/TERM=dumb, redirected output, CI, SSH and sudo. Animation only when interactive TTY and useful; no cursor escapes in logs; stable line output without spinners in pipes. Never clear terminal history. Proposed global color/output flags require compatibility audit. Avoid heavy dependencies unless demonstrably justified; keep standalone packaging and Python standard library where practical. Sanitize untrusted Docker/release/config text including terminal control sequences, not only ANSI colors. No raw env, credentials, SQL or sensitive output. Terminal snapshots and PTY/non-TTY tests required. User approves visual concepts before implementation.

## 6. CLI-03 — status and doctor (P1)

Status = concise operational overview; doctor = independent, detailed diagnostics. Distinguish configured/expected, actual runtime, local readiness, external access and proof freshness. Display release/previous/launcher, role/profile, applied/draft revision, pending phase, last operation, backup age and disk; ingress modes separately for storefront/admin and Core–Edge link; services grouped by role. Show applicable stopped/missing vs intentionally disabled/dormant vs unknown, not one generic error. In particular Billing retained/dormant/unknown per actual financial-state policy; no inference that disabled provider means Billing can stop. Never infer external HTTPS or provider health from local container health.

Doctor: existing network/IPAM/port/interface checks, Docker daemon/Compose versions, ownership/mount status (redacted), migration history, configured vs effective CPU/RAM, readiness, TLS/SNI as applicable, backup and monitoring view verification proposal. Independent checks continue if unrelated checks fail. Show severity, evidence, cause if known, suggested bounded command and overall result. Keep unsupported/not-applicable/not-checked distinct from pass/fail. Proposed verbose/detail filters and JSON use same typed result model; no duplicated probes solely for rendering. Do not add periodic SQL/healthcheck work. Existing status/doctor remain read-only even when suggesting repairs; no hidden container creation, starts, or downloads. Profiler report card not required and explicitly deferred along with admin integration.

## 7. CLI-04 — operation experience and lifecycle (P0/P1)

Implement section 3 first as a narrowly scoped reliability work package, then presentation. Cover install/up/down/restart/update/rollback/recover/backup/restore/restore-finish/config apply/rollback. Show current → target, phase, actual elapsed duration, known affected services, previous results, skipped stages and reason, bounded waits and exact safe next action. Use actual Docker progress where available; layer progress is not global percent; otherwise indeterminate phase with elapsed time. No invented ETA, percentage, or progress increments unrelated to completion. Avoid frequent polling and repeated expensive Docker inspection. Preserve existing timeouts, failure exit status, drain semantics, database safety and concurrency guard.

Confirmations: plain description of effect and required input (yes, exact version, backup ID, username/order as applicable); retry typo without silently accepting it or resetting entire operation; clear cancel/EOF/Ctrl-C behavior; never bypass typed destructive confirmation with --yes if current contract requires it. No secret echo or passwords in args/history. Provide scoped, sanitized Docker diagnostics with failing phase/service/exit code, actionable recovery and bounded details; do not dump raw stdout/stderr blindly. Logs must be safe even if provider/Docker embeds sensitive text. Differentiate preflight error, download failure, DB incompatibility, pending recovery, degraded readiness and external not checked. Keep restore and owner-recovery protections intact. End each command with honest success/failure/partial and next step.

## 8. CLI-05 — interactive configure and existing configuration lifecycle (P1)

Keep a single existing role-aware editor and schema/preflight/apply pipeline. Navigation: list only applicable sections, active versus draft values, Enter retains value, /back discards current section edits, q cancels session, save draft, draft-only, Review & Apply. Explain defaults, units, validation and dependent prerequisites before prompt. Preview full diff (including prior draft edits), affected services, session invalidation, ingress cutover and expected interruption; confirm once per approved plan except existing protected actions. Validate complete proposed state, not independent fields only. Preserve unknown-but-valid manual values, unrelated keys, draft and config revisions, fingerprints, last successful applied config, existing locks and history. No direct .env-to-runtime mutation outside apply, no background automatic application. First install with saved draft still requires explicit startup. No-op should not recreate services. Rollback is config rollback versus release rollback; explain which is being changed and required protected files.

Existing sections: Storefront/Admin ingress, Core–Edge link, resources, mail, backups. Maintain independent ingress modes Direct / External HTTP / External HTTPS, explicit bind ports, trust/allowed clients separation, upstream TLS identity checks, mTLS transport, project/volume identity and actual Docker port checks. Never make Cloudflare mandatory. Do not relax network isolation for convenience. Support same-server and split proxy layouts.

## 9. CLI-06 — TECH-12C-CLI (previously agreed documentation; implementation still deferred)

Carry forward the complete historical contract in the linked review, not the web-admin TECH-12C proposals. Revalidate actual schema at implementation after any intervening TECH-01/02/04/05 changes. Explicit review and approval needed before coding.

### Security
- ADMIN_2FA_POLICY required/optional/disabled; default required unchanged, clear active/draft values and consequences, explicit warning for weaker policy. ADMIN_SESSION_HOURS (default 12 hours) and ADMIN_IDLE_MINUTES (default 30 minutes) with current validation/units. Do not change server semantics.
- Preserve synchronizeAdminPolicy, session revocation, challenge invalidation and passkeyInvalidatedAt on relevant policy changes; ensure safe OWNER re-entry. Test TTL changes separately; don't imply all changes revoke all existing sessions.
- Do not put global 2FA/session policies or keys into web admin; don't alter self-service 2FA, passwords or Passkeys.

### Remnawave
- Existing REMNAWAVE_ENABLED, REMNAWAVE_REVISION_MODE, REMNAWAVE_STAGING_ORIGIN, REMNAWAVE_STAGING_LINK_ORIGIN, REMNAWAVE_STAGING_INSTANCE, REMNAWAVE_STAGING_SQUADS, REMNAWAVE_TRUSTED_DISCOVERY_TAG; current access writes, profile adoption, extension import, contact writes and MZT_ENABLE_PANEL_EGRESS gates.
- Existing REMNAWAVE_SYNC_INTERVAL_SECONDS (60, range 60..3600) and REMNAWAVE_INVENTORY_INTERVAL_SECONDS (10, range 5..300) from reviewed baseline; revalidate against implementation base. Do not change defaults or runtime cadence incidentally.
- Protected-file token handling, origin/instance/tag/squads prerequisites, explicit warning and separate external readiness. No auto-enable writes, no weakening binding/adoption checks, no profile rebind/import/mutation just from configuring. No claim of verified live integration based on staging settings.

### Authentication / OAuth / Mail
- GOOGLE_AUTH_ENABLED, TELEGRAM_AUTH_ENABLED, GOOGLE_CLIENT_ID, TELEGRAM_CLIENT_ID, TELEGRAM_OIDC_VERIFIED, MZT_ENABLE_OAUTH_EGRESS according to current schema. Client IDs regular values; secrets remain protected files. Show required redirect/browser origins and missing files, preserve paired validation and actual Telegram verification gate; never set verified just because credentials exist.
- Distinguish enabled authentication from admin registration policy; warn if disabling an existing login method. No account merge/recovery bypass. Preserve existing mail MZT_ENABLE_SMTP_EGRESS, MAIL_FROM, smtp_url file, outbox semantics; no duplicate configuration path.
- Role matrix: Edge must not receive Core secrets. Existing supported TLS/SMTP/OAuth/panel replacement via protected files and check/apply; no automatic critical DB/signing/encryption/backup key rotation. Snapshots contain fingerprints, not copies; operator supplies approved old files for rollback. Never restore revoked credentials or bypass missing files.
- Acceptance: role matrix, missing files/invalid values, cancel/round-trip/draft-only, policy changes and OWNER access, session behavior, gate combinations, invalid panel identity, no unapproved writes, OAuth incomplete pairs/unverified OIDC, mail queue continuity, no unrelated changes. Real provider tests separately approved.

## 10. CLI-07 — stable machine output (P1/P2)

Propose --json for version/status/doctor/config show/check/diff/history and update --dry-run first. Define versioned schema, command, timestamp, release/role, result, typed checks with stable codes/severity/applicability, safe details and explicit unavailable fields. JSON stdout only, diagnostics stderr, no ANSI/prompts in JSON; retain actual exit codes, no success if required checks fail. Avoid exposing tokens, passwords, raw env, full secret paths, SQL, identity or customer data. For mutating commands consider versioned event stream only after read-side contract stable; never mix progress text into JSON. Noninteractive mode fails clearly when explicit confirmation is needed; no implied --yes. Automation consumes same validated result model, not regex parsing human strings. Golden schema/compatibility tests and examples.

## 11. CLI-08 — discoverability (P2)

Grouped help, role-specific descriptions and examples, command help/flags, concise next-step hints, shell completion (bash first; zsh/fish optional) with no Docker mutations or privileged dynamic lookups. Document troubleshooting, config vs release rollback, stop vs restart, install/configure/up, normal update and recovery; exact installed version behavior. Preserve existing invocation patterns and bounded compose inspection. Optional logs/diagnostic export or update-check commands are proposals, not approved implementations; first show evidence of need and redaction/read-only guarantees.

## 12. Related deferred work — do not silently activate

TECH-10 Deployment Storage & Safe Image Cleanup: keep original detailed spec. Proposed cleanup --dry-run and cleanup only after separate approval. First read-only inventory of Docker data-root/backup/root filesystem, image digest/ID/reference ownership via verified retained release manifests, stopped and running containers, shared layers and unknown refs. Protect current/previous/pending/last-successful/three newest/all retained recovery points and all other projects; fail closed on missing historical evidence, recheck under lock and immediately before deletion. No force, global prune, age-only or dangling-only deletion, container/volume/DB/backup/secret/config deletion or common build cache cleanup. Estimate reclaimable bytes honestly. Automatic cleanup after successful committed update only if separately approved policy, never during rollback/restore/recovery, and cleanup failure must not invalidate successful update. Keep deferred; diagnostic disk facts can be evaluated in CLI-03 without deletion.

TECH-11 Private Release Infrastructure: separate PRI-01..04, no change to package permissions or trust scheme in CLI program without approval. Preserve checksum, provenance, GHCR access, environment approval, scans and migration gates. v2.5.0 metadata reported immutable=false; review repository setting separately, do not bypass verification.

Profiler: standalone tool first. Planned observer efficiency, adaptive sampling, spike analyzer, healthcheck correlation, before/after, autonomous HTML report; periodic file export and Admin API/UI integration postponed for explicit feasibility decision. No Docker socket/root access for web admin, no metrics DB by default, no scheduled background load introduced by this CLI plan. Do not couple CLI availability to Profiler.

## 13. CLI-09 — acceptance and release gate (P0)

| Dimension | Required evidence |
|---|---|
| Compatibility | Existing commands/flags/exit status/launcher packaging, old release → new, rollback and recovery, no schema changes solely for CLI |
| Roles | Single/Core/Edge, Direct/External HTTP/HTTPS, independent ingress and split link, explicit external not checked |
| State | clean install, first up, stopped/running/no-op, active vs draft, pending crash checkpoints, missing files, lock contention, full disk |
| Safety | DB history/identity, backup/restore/restore-finish, permissions, secrets redaction, OWNER recovery, no unrelated containers/volumes, no broadened gates |
| Runtime | Billing empty/retained/error, Notifications optional, monitor view and sentinel, readiness, no idle CPU regression or extra permanent process |
| Terminal | narrow/wide, TTY/PTY/non-TTY, NO_COLOR, dumb/ASCII, redirected output, prompts/cancel/EOF, CI; sanitized snapshots |
| Automation | JSON valid/stable, correct exit code, no hidden mutations, safe noninteractive failures |
| Release | full Toolchain, Deployment, Infrastructure and Release Rehearsal on exact final SHA; published predecessor update/rollback and actual PostgreSQL evidence |

Compose versions 2.40.0 and 5.8.1 where existing acceptance supports them. Test failures and limits retained; CI does not prove external VPS/proxy/provider behavior. Before implementation close or explicitly carry forward v2.5.0 functional acceptance (monitoring view OK, doctor and browser access); performance measurements accepted but do not prove those checks. No production changes without owner approval. Execution Efficiency — Waiting Only: use blocking/reasonable waits for tests/builds/CI, never reduce reasoning, coverage or security.

## 14. Sequencing and control points

| ID | Deliverable | Dependency |
|---|---|---|
| CLI-01 | Inventory, evidence, contracts, gap register | current baseline recheck |
| CLI-02 | Terminal design system and approved mockups | 01 |
| CLI-03 | Read-only status/doctor | 01, 02 |
| CLI-04 | Lifecycle correctness substage, then progress/confirmations | 01; presentation depends on 02 |
| CLI-05 | Existing interactive editor UX and lifecycle | 01, 02, 04 |
| CLI-06 | TECH-12C-CLI sections | 05, refreshed schema and approval |
| CLI-07 | Versioned machine-readable interface | 01, 03, 04 |
| CLI-08 | Help/docs/completion | stable command contracts |
| CLI-09 | Integrated compatibility and release readiness | accepted scope |

Prioritize correctness before visual polish even if numbering differs. Each stage: freeze baseline, propose scope, implement only after approval, test, report exact SHA/evidence/limitations, owner checkpoint. Future implementation branch to be agreed, suggested work/cli-experience from then-current main; do not merge older planning/operational branches blindly. This planning document alone changes no application, release, configuration or VPS. No release version assigned. Scope for TECH-10/11 and Profiler integration remains explicitly deferred.
