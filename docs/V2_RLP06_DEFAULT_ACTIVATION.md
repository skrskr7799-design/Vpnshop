# RLP-06 — default activation decision

Owner decision 2026-12-25: enable the already tested combination on all Single/Core installations, including missing settings in existing configurations. Explicit values remain authoritative. No default changes to Edge, diagnostic budgets, native hashing strength, actor quotas, secrets, schema, or deployment topology. This is a release-policy change, not a claim of sustained capacity.

| Setting | Absent/default | Explicit rollback |
|---|---|---|
| PUBLIC_PASSWORD_ADMISSION_SLOTS | 1 | 0 |
| ADMIN_PASSWORD_ADMISSION_SLOTS | 1 | 0 |
| READ_ADMISSION_MODE | verified-read-v1 | legacy |

The runtime parser, Compose default, preflight, new-install templates, and CLI prompt agree. CLI derives the displayed fallback from the loaded release preflight, so a retained launcher editing an older supported release does not invent newer defaults. Existing explicit 0/legacy settings remain disabled. Test runners preserve the historic legacy fixtures explicitly; config unit tests assert the actual defaults, and the deployed RLP-05 enabled comparison now omits all three settings, verifying the default through actual rendered containers and real login/read/diagnostic traffic; the explicit disabled control remains unchanged. The original exact RLP-05C evidence is historical. Exact new candidate CI is required before release.

To disable after upgrading, edit in Configure → Admission policy and review/apply the settings above. Keep prior keys removed before downgrade to a release that does not recognize them, using the established configuration and rollback checks. Do not equate these opt-out controls to proof of an instantaneous or disruption-free rollback: service reconciliation may interrupt traffic. Full external Split, sustained service-wide coordination, cross-tab recovery, signed installed-version upgrade and physical SSH, and RM-06 remain separate unverified gates. The project owner deferred long tests due to unavailable test stand.
