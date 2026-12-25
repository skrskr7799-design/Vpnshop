# CLI-01–03 — MZT Control
Base: exact RLP-05C head `7402c90d0a7d8bab3b0ae08ee6e50d0779134eb5`, PR #34, verified seven workflows, 595 PostgreSQL integration tests, eight deployed diagnostic cases. This work is a separate stacked branch; it must not change the RLP branch, main, deployed hosts or release state.

## Design

A sparse, borderless terminal workspace with the MZT lavender accent (256-color approximation), semantic text badges, contextual descriptions, and no forced background. Interactive terminals at least 44×13 receive a scrollable, keyboard-driven workspace; wide terminals show a separate context column with selected action, category and shortcut, while narrow terminals keep a single column; arrows, Home/End and letter/number shortcuts highlight a choice, Enter executes the selected command, Escape highlights Back/Exit and still requires Enter. The terminal is restored before every field, hidden credential prompt, operation or confirmation. There is no shell interpolation, terminal control sequence from configuration values, automatic destructive action, guessed health or fake progress.

```sh
sudo vpnshop menu
sudo vpnshop menu --plain
sudo vpnshop configure
sudo vpnshop configure --plain
```

Narrow/dumb/non-TTY or unsupported curses terminals fall back to stacked text sections using the original letter + Enter flow, not a cramped single-line menu. `NO_COLOR` or `VPNSHOP_PLAIN=1` selects line mode, including reports. Interactive output wraps long records; noninteractive records retain the previous formatting. Existing flags, direct commands and all underlying operation/confirmation/lock/recovery code remain authoritative.

- Operator workspace: release/role from validated installed metadata; explicitly not a live health check. Existing Status/Doctor, Configure, config diff/history, explicit backup confirmation and guided maintenance (CLI-03). Pending operations hide mutation shortcuts; selected operations call the original parser, requirements and dispatcher, which still enforce the real lock/journal.
- Configurator: role-aware Connection, Integrations, Runtime and Draft actions. Shows session edit count and prepared credential count, not private values. Save draft and Review & apply remain separate, with the old preflight/service impact and confirmation. Review session edits lists only changed field names and count of prepared credential replacements, never values. Existing /back section rollback and q discard behavior unchanged. No apply shortcut in initial/draft-only mode.
- Quick edit: explicit allowlist for resource profile and supported password/read admission fields, using the existing value/validation machinery. No generic raw config editor; dependent ingress, Remnawave, mail and backup workflows remain guided. Admission settings remain experimental and their choices unchanged.
- Stage progress: every Update/Up phase reports truthful completion or failure, retains heartbeat, never streams error bodies and never fabricates a percentage.
- New presentation module is concatenated into the same verified standalone launcher; no added runtime dependency, no archive inventory change or installed Python import requirement.

## Acceptance

Local checks: CLI-01: 64 CLI tests, including the previous 57 and seven new tests covering real PTY arrows and terminal restoration, narrow line wrapping and control sanitization, selection without automatic execution, dispatcher compatibility and pending-state block, independent quick edit with discard, plain output and truthful phase completion. 28 release tests, including source-free reproducible launcher, menu/help and plain flag. CI must verify candidate packaging and container integration on the exact branch. Real handset SSH field acceptance remains open.

## CLI-02 — configuration and diagnostic presentation

Rich terminals open a contextual section workspace for leaf settings whose topology is already configured. Public/admin listener ports, Core-side transport port, Remnawave sync/inventory intervals, enabled SMTP sender identity, local backup and enabled off-site monitor have independent edits. Mode, identities, trusted proxies/client access, binding changes, credentials and activation/deactivation stay in the established guided setup; there is no arbitrary key editor. Back leaves settings unchanged; /back retains the section snapshot rollback and q retains session cancellation. Plain/legacy line mode keeps its existing guided prompts and independent resource/admission Quick edit. All fields use the same value machinery and the existing full draft preflight, service impact, confirmation and transactional apply. No private credential contents are rendered in the section workspace.

Status/Doctor and config preflight use quiet, borderless section headings in the interactive terminal. They retain existing evidence, error semantics and exit codes, and do not imply a skipped or remote check passed. Degraded status no longer traps an operator outside the workspace; the most recent diagnostic exit result is preserved. Known-safe values in the existing actual configuration diff retain their original allowlist; credentials are never printed. Config preview distinguishes changes, material/drift, affected services and actual running-service interruption. Noninteractive, NO_COLOR and plain reports remain unchanged.

## CLI-03 — guided maintenance

The operator workspace routes through the existing parser, requirements and dispatcher; no shell or automatic --yes. Maintenance actions include signed update preview or update (provenance required), rollback with coordinated-order entry if applicable, configuration check/apply/rollback, backup restore on Single/Core only, and service start/stop/restart with explicit confirmation. The existing release, rollback, restore and configuration confirmations remain in force. Input and IDs are checked before dispatch; blank cancels prompts. If a journal is pending, normal maintenance is unavailable; resume/cancellation options reflect the recorded phase and the actual dispatcher revalidates every condition. Reconciliation requires the typed restore ID and the existing confirmation. Installation and administrative recovery retain dedicated commands, with the guidance accessible in the workspace. Installation phases and direct backup show real heartbeat and final completion/failure while preserving operations.

Local CLI-01–03 acceptance: 70 CLI tests and 28 release packaging tests. Includes real PTY keyboard/terminal restoration, edit/cancel isolation, role-dependent leaf selection, hidden trust/identity/credential changes, existing plain workflow, signed preview/update arguments without --yes, pending restore isolation, Edge restore omission, explicit service confirmation, and the original recovery and transactional configuration coverage. Full CI and physical SSH acceptance remain separate. No signing, migration, rollback, runtime policies, database or Docker topology rewritten.

## CLI-04 — update information hierarchy

Rich terminals add an eight-stage, append-only update transcript: acquisition, validation and plan, confirmation, image and ownership preparation, recovery journal preparation, target validation/switch, service reconciliation and readiness, launcher/journal finalization. Each completed group is counted only after the underlying group succeeds; the bar measures stages, not time or download bytes. Existing individual steps, notes, elapsed heartbeat, image names, approval prompts, errors and recovery semantics are preserved. A dry run has two planning stages and explicitly does not simulate a deployment. An already-current release stops after planning rather than showing a fictitious completed rollout. Plain, redirected and unsupported terminals keep the original transcript.

A successful update adds the actual old/new release, counts of changed/unchanged manifest image references, unique image pulls/cache hits during preflight, safety backup ID (if created), local readiness and duration. It does not claim exact container restarts, transfer bytes or external ingress verification. On interruption the stage, completed count, elapsed time, actual current release and journal phase (if readable) are shown with the existing status/recover guidance. The original error and exit semantics remain authoritative. No additional Docker or database queries are performed for presentation on success; failure reads only the existing release pointer and recovery journal. Status/Doctor prioritization is a separate follow-up.

## CLI-05 — Status and Doctor information hierarchy

Rich terminals keep the full, streaming diagnostic transcript, in the same order and with the same individual details as before. A compact final summary puts the actual failed checks first, then non-failing observations (for example an unapplied draft, a starting container, a soon-expiring certificate or an unresolved payment), then checks that were not performed or only partly performed. A detected application/configuration drift, pending journal, migration mismatch, panel failure, port conflict or effective resource mismatch retains the former exit semantics. "Not checked" and "not applicable" never count as passed. Scope is explicit: Status is a local snapshot; Doctor is deeper local diagnosis, not proof of remote reachability. Container state counts come from the existing project inventory, exclude one-off containers, and are not health counts. The summary gives elapsed time and relevant existing recovery or read-only diagnostic guidance; no action runs automatically.

The index collects labels, not exception bodies or private data, from explicit structured results or controlled diagnostic messages. It makes no extra Docker, filesystem or SQL probes; all original evidence continues to stream as it is obtained. Plain, NO_COLOR, narrow and redirected output retains its existing record sequence and exit codes. Tests drive the real Status/Doctor command dispatcher on healthy/degraded fixture data, compare every former record and the underlying calls with rich mode, and cover individual warning/unchecked precedence, Edge and a pending operation. Local acceptance: 79 CLI and 28 release tests.

## CLI-06 — Storage Maintenance

The operator workspace includes Storage maintenance on Single/Core/Edge installations without a pending journal. It calls the same direct commands, without an automatic confirmation or a global system prune.

```sh
sudo vpnshop cleanup                         # preview only (also --dry-run)
sudo vpnshop cleanup --apply                 # review exact eligible IDs, type cleanup
sudo vpnshop cleanup --images-only --apply
sudo vpnshop cleanup --containers-only --apply
sudo vpnshop cleanup --images-only --image-id sha256:<full-id> --apply
sudo vpnshop cleanup --containers-only --container-id <full-id> --apply
sudo vpnshop cleanup --build-cache-only                # host-wide preview
sudo vpnshop cleanup --build-cache-only --apply        # separate typed cache confirmation
```

Preview reports Docker host image/container/volume/cache totals and reclaimable estimates, Docker data filesystem free space, protected releases, and exact candidate IDs. The sum of candidate image virtual sizes is **not** actual reclaimable space (shared layers); the after-report gives fresh Docker totals, counted successful removals/refusals and measured free-space change, which includes concurrent host activity. Container-specific storage estimates are not asserted. The default never deletes anything. The deployment lock covers inventory, approval, revalidation and deletion; interrupted lifecycle operations block cleanup. Only the standard local Docker Unix socket is accepted, all inventory and mutation calls are pinned to that socket, and daemon identity and candidate plan are checked again after approval.

Current, previous and last-successful release manifest digests are protected, including aliases; every container on the daemon, including stopped foreign containers, protects its referenced image. Unused images are eligible only with positive immutable VPNShop repository digest ownership and no foreign tag/digest alias. Unknown or purely local/dangling images are deliberately retained. Containers must be explicitly exited, read-only, non-one-off, match both the exact local Compose role project and installation working directory, use an eligible obsolete image of the expected logical service, and have no persistent-volume or writable mounts. Database, backup/migration and other unclassified containers are not candidates. Normal cleanup only issues non-forced full-ID container removal (no volume flag) and image removal with `--no-prune` (no parent pruning). Candidates are revalidated and a newly found candidate is never silently added after approval. Docker refusals are counted as skips; nonzero exit reports partial progress rather than forcing removal. Do not run manual parallel Docker mutations during maintenance. No volumes, networks, database contents, release bundles or backups are deleted.

Build cache is an **independent host-wide** operation: only dangling cache older than seven days, under a distinct typed confirmation. It can affect future build speed of other projects, not their containers or persistent data. The exact age-filtered cache reclaimable amount is not claimed. See [Docker image removal](https://docs.docker.com/reference/cli/docker/image/rm/), [disk usage](https://docs.docker.com/reference/cli/docker/system/df/) and [builder cache cleanup](https://docs.docker.com/reference/cli/docker/builder/prune/).

Local acceptance checks real command dispatch against deterministic mocked Docker inventory, targeted and combined scopes, reference/digest protection, read-only preview, confirmation rejection, changed inventory, partial removal, pending journal and separate local-socket/cache controls. The disposable standalone acceptance additionally creates a unique old image in its loopback registry, verifies exact source-free CLI removal of the eligible exited fixture, foreign-image-reference and foreign-tag retention, current-image and volume preservation. No real production host is modified.


## CLI-07–09 — physical SSH polish (v2.7.1 feedback)

CLI-07 refines rich terminal contrast with an explicit lavender heading, neutral labels and values, and semantic green/amber/red/blue-gray states. The operator menu uses shorter descriptions and does not repeat the group on every row. A small-terminal footer remains legible, and the actual selection/Enter/Escape flow does not change. The original plain/NO_COLOR/pipeline path is retained; no background is imposed.

CLI-08 fixes the public admin without 2FA warning observed on a real Status screen. It appears in the attention summary and retains the previous non-failing exit semantics; rich interactive stderr deduplicates only that exact controlled preflight warning, never other stderr. Doctor presents existing container limits in a borderless service/CPU cores/RAM MiB table with explicit unlimited and rendered-limit differences. All original checks, local/remote boundaries, failure handling and Docker/SQL call counts remain unchanged. No administrative policy is changed.

CLI-09 provides a short, collision-aware display ID and logical image/service name in a compact read-only cleanup preview. Free disk capacity also shows the actual free percentage. `sudo vpnshop cleanup --details` prints full IDs and repository digest references; redirected and plain previews retain the full output automatically. `--apply` always prints the exact complete eligible plan before typed confirmation and still uses the same full IDs, endpoint pinning, lock, eligibility/revalidation, non-forced removal and data protection. Short IDs are never accepted as CLI mutation targets. Candidate image sizes remain virtual, not exact reclaimed space. The separate host-wide cache operation remains unchanged. No extra Docker probes.

Local acceptance: 91 CLI and 28 release tests including exact public-admin warning index/dedup, semantic colors, table wrapping at 44/70/80 columns, compact versus detailed plan with identical probes and full-ID before approval, collision expansion, and every existing storage guard. CI disposable Docker acceptance additionally exercises compact and detailed previews through a real 74-column PTY and checks the same candidate without deletion before the existing exact removal acceptance. Physical production polish is not asserted until Roman reviews the new release in his own SSH terminal.
