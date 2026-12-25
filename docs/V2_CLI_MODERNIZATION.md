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
