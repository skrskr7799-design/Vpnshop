# CLI-01 — MZT Control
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

- Operator workspace: release/role from validated installed metadata; explicitly not a live health check. Existing Status/Doctor, Configure, config diff/history, explicit backup confirmation and a non-executing update/recovery guide. Pending operations hide mutation shortcuts; selected operations call the original parser, requirements and dispatcher, which still enforce the real lock/journal.
- Configurator: role-aware Connection, Integrations, Runtime and Draft actions. Shows session edit count and prepared credential count, not private values. Save draft and Review & apply remain separate, with the old preflight/service impact and confirmation. Review session edits lists only changed field names and count of prepared credential replacements, never values. Existing /back section rollback and q discard behavior unchanged. No apply shortcut in initial/draft-only mode.
- Quick edit: explicit allowlist for resource profile and supported password/read admission fields, using the existing value/validation machinery. No generic raw config editor; dependent ingress, Remnawave, mail and backup workflows remain guided. Admission settings remain experimental and their choices unchanged.
- Stage progress: every Update/Up phase reports truthful completion or failure, retains heartbeat, never streams error bodies and never fabricates a percentage.
- New presentation module is concatenated into the same verified standalone launcher; no added runtime dependency, no archive inventory change or installed Python import requirement.

## Acceptance

Local checks: 64 CLI tests, including the previous 57 and seven new tests covering real PTY arrows and terminal restoration, narrow line wrapping and control sanitization, selection without automatic execution, dispatcher compatibility and pending-state block, independent quick edit with discard, plain output and truthful phase completion. 28 release tests, including source-free reproducible launcher, menu/help and plain flag. CI must verify candidate packaging and container integration on the exact branch. Real handset SSH field acceptance remains open.

The next passes should polish dependent-field interaction, the entire status/doctor and configuration-impact reports, installation/update/recovery user journeys and final real-device SSH review. No rewriting release security, signed update, Docker topology, secret handling, migration/rollback rules or runtime policies. CLI-01 is the first implementation pass, not complete CLI modernization.
