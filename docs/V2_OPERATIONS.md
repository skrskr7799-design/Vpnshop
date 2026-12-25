# VPNShop V2 operator CLI

The verified standalone Bash launcher needs Python 3.11+, Docker Engine with Compose 2.40+, curl, tar, OpenSSL, sha256sum and flock. Use sudo/root on the deployment host. The distribution uses ready-made image digests. See [release process and launcher verification](RELEASE_PROCESS.md).

## Install and operate

```bash
sudo ./vpnshop.sh install latest --role single --configure
# Provision files listed for the chosen configuration.
sudo vpnshop config check
sudo vpnshop up
sudo vpnshop status
```

Use `--role core` or `--role edge` for split deployment and follow their transport and TLS requirements. `install` prepares the installation without starting workload services. `--configure` opens an optional terminal editor after installation. To automate installation, omit that flag, populate `/opt/vpnshop/config/.env` from the role template and provision the applicable operator secret files. Use the same `config check` and `up` commands for both paths. If editing is cancelled, the prepared installation remains available. Single and Core templates enable local logical backup by default and require an independently stored `logical_key`. Edge generates no Core credentials. For rootless ownership mapping the installer may need to pull a vetted edge image and run a short isolated UID probe. See [network and secret setup](V2_DEPLOYMENT.md).

State, backup archives, config and secrets remain outside the releases. `current` and `previous` are validated relative links. Each role keeps its stable Compose project, volume names and project directory. File-backed monitoring config paths are keyed by content so a release-directory change does not recreate monitoring services. Existing volume names must be mapped in a rehearsed legacy migration. Install refuses known existing VPNShop Compose resources. During PASS 06 inventory the actual old project and volumes, keep its credentials and certificates, rehearse a verified restore and reconcile queues and financial history on the isolated target before switching. See [legacy cutover requirements](V2_DEPLOYMENT.md#backup-and-legacy-cutover).

`up` checks effective permissions and prerequisites, obtains required image digests, runs a migrator for new PostgreSQL only and waits for readiness and HTTPS. `down` stops the installed Compose project by its verified role and container IDs, with PostgreSQL stopped last. Containers, networks and volumes are retained. A valid rendered Compose configuration and certificates are unnecessary for stopping. The deployment lock and pending recovery journal still apply. `restart [service]` waits for readiness and starts a stopped listener without starting other dependencies. `status` and `doctor` are read-only; a failed check leaves independent checks available. A private admin ACL may permit only TLS probing from Core itself. Provider calls are not part of diagnostics. `compose ps|images|top|port` and `compose config --services` provides a bounded operator view without volume deletion or service mutations. `admin bootstrap`, `admin recover` and `admin list` use the installed admin runtime. See [OWNER operations](V2_ADMINISTRATION.md).

During `up`, the CLI reports configuration and environment checks, file and ownership checks, PostgreSQL and migration status, service convergence, ingress readiness and the applied revision. The image counter counts missing unique digests. A blocking stage prints elapsed time approximately every ten seconds. Each stage reports its outcome without streaming Docker or PostgreSQL output. A repeat startup reports cached images, already applied migrations and the existing configuration revision as skipped.

```text
Up                       Check required images · OK
Up                       Pull image 1/1 · admin-edge, public-edge · OK
Up                       Start PostgreSQL and wait for readiness · OK
Up                       Initialize database and verify migrations · OK
Up                       Check service readiness and ingress · OK
Up                       Record successfully applied configuration · OK
Deployment is ready.
```

The feedback audit also found longer waits in standalone `backup` (export and verification), `restore` and `recover` (decryption and PostgreSQL restore), `config apply` and `config rollback` (Compose reconciliation), targeted `restart` and `down` (Docker waits). Their progress reporting is outside this change. `update` already reports several of its longer stages.

For private GitHub, use `--github-token-file /protected/read-token` with a root-owned file accessible only by root and repository contents read access. Use `--attest` with a recent authenticated GitHub CLI or `--sha256` with a trusted preverified archive digest. Without either flag the CLI reports GitHub HTTPS and checksum verification only. Private GHCR uses separate read-only registry credentials and Docker's credential store. Pass the token via stdin and run commands with the same Docker config.

```bash
sudo sh -c 'docker login ghcr.io --username "$1" --password-stdin < /protected/ghcr-read-token' sh OPERATOR
```

## Interactive configuration

Run `sudo vpnshop configure` on an existing installation. Select only the section to change. The menu reflects the installed role. Storefront and administration edit their respective ingress. A split role adds the Core–Edge link. Single and Core offer resources, mail and backup controls. Use the existing provider instructions for OAuth and Remnawave and keep their credentials in the secrets directory.

```text
Deployment role          single
p storefront · a administration · r resources · m mail · b backups · s save draft · y review & apply · q discard: r
Resource profile (auto/micro/small/standard/large) [small]: micro
p storefront · a administration · r resources · m mail · b backups · s save draft · y review & apply · q discard: y
Changed settings         RESOURCE_PROFILE
Affected services        db
Availability             Affected services may briefly be unavailable while they restart.
PostgreSQL               Plan a maintenance window: database work may pause.
Type yes to apply this configuration.
```

Press Enter to keep the displayed value. Use `/back` to return to the menu and discard edits in the current section while preserving other section edits. Review & Apply compares the entire draft with the applied revision, including edits made before entering the editor. Common non-secret values such as ports and resource profiles show old and new values. Sensitive or unfamiliar values show the fact of change only. Use `q` or `/cancel` to discard the editing session without writing either draft file. At the apply confirmation, anything other than `yes` cancels before writing the draft or changing services. Use `s` or `configure --draft-only` when an automation system or another operator will apply the settings later. The first installation saves a draft and lists missing operator files for a preflight-valid policy. It starts only with `up`. Existing manual workflows and `config apply --yes` remain available.

In External mode on loopback the editor shows a probe command and recent `untrusted-ingress-peer` addresses from the applicable project and listener. Run the probe without forwarding headers and confirm the recorded socket source against the intended proxy and host boundary. On a first switch there may be no events until that listener runs. Enter the verified address explicitly. When Docker NAT collapses independent sources into one address, restrict reachability before trusting that address. See the [Local ingress procedure](V2_DEPLOYMENT.md#select-ingress-for-each-browser-facing-listener).

## Operator workspace

Run `sudo vpnshop menu` for the role-aware interactive manager, or `sudo vpnshop menu --plain` for a line-oriented SSH interface. Maintenance routes signed updates, rollback, configuration checks, restore and service actions through the existing confirmations and recovery journal. Existing direct commands retain their behavior. `sudo vpnshop configure --plain` keeps the same section and field workflow without fullscreen navigation. See [MZT Control design and acceptance](V2_CLI_MODERNIZATION.md).

**Admission defaults (v2.7.0).** Single/Core use one native password slot per Public/Admin API and `verified-read-v1` for selected authenticated reads when the settings are absent. Explicit `PUBLIC_PASSWORD_ADMISSION_SLOTS=0`, `ADMIN_PASSWORD_ADMISSION_SLOTS=0` and `READ_ADMISSION_MODE=legacy` restore the prior policy. The mode remains limited in scope and longer external qualification is deferred. Edge has no such settings. Use Configure → Admission policy, review and apply; a change recreates affected API services. Prior releases lacking the settings require their removal before rollback using the existing compatible configuration workflow. See [admission activation and evidence](V2_RLP06_DEFAULT_ACTIVATION.md).

## Configuration lifecycle

Edit `/opt/vpnshop/config/.env` and, to choose the resource profile, `/opt/vpnshop/config/resources.env`. These files are the draft. The CLI records the last internally verified configuration in protected state. It compares the expected service configuration with live Compose labels, image and container status. `status` reports the draft and running state separately.

```bash
sudo vpnshop config show
sudo vpnshop config check
sudo vpnshop config diff
sudo vpnshop config apply
sudo vpnshop config history
sudo vpnshop config rollback
```

- **Check and apply.** Prepare required secrets or certificates, then inspect `check` and `diff`. They report changed keys, affected services and drift. The preview distinguishes creating services from reconciling running workloads and warns about an affected running database. These commands validate the target listener against system sockets and Docker port publications when available. Docker still verifies the final bind. Apply accepts `--yes` for automation. It reconciles affected or drifted services without running migrations, touching unrelated containers, or changing the role, Compose project or volume identity. A verified no-op leaves containers in place. A profile change can recreate PostgreSQL to apply its limits. Allow for downtime when replacing a listener or resizing PostgreSQL.
- **Compatibility.** First `up` records a successful baseline. For an already running installation without a record, keep the settings that match the existing Compose containers while recording the baseline. Subsequent `up`, `restart`, `update`, `rollback` and `recover` use applied state. `up` and `restart` report unapplied draft changes and point to `config apply`. `rollback` rolls back the release; `config rollback` switches to the last applied configuration and preserves the editable draft. A release rollback validates the applied configuration with the target release before switching. For an older target that only understands Direct, apply a compatible Direct configuration first and remove keys its preflight does not recognize. The configuration-aware host CLI remains installed across that downgrade. PostgreSQL compatibility and Core/Edge rollout restrictions still apply.
- **Recovery.** Config operations share the existing lock and pending journal with release operations. If readiness fails, the CLI attempts to restore and verify the last applied configuration. If interrupted, use `vpnshop status` and `vpnshop recover --yes`. Recovery uses the recorded candidate even if the draft has since changed. Before a candidate reaches verified state, `vpnshop recover --cancel --yes` restores the previous configuration where available. Once verified, finish recovery and use `config rollback` for a separate rollback. External proxy or DNS failure is independent of internal readiness. Verify the public endpoints from the intended source before directing traffic.
- **TLS and credentials.** Snapshots retain settings, resource profiles and fingerprints of mounted secret files. The CLI stores no copies of keys or credentials. For an approved TLS or SMTP/OAuth/staging-panel credential replacement, stage the files in the existing secrets directory and use `config check` and `config apply`. Apply refreshes the services that consume changed files. Provider availability is a separate check. Treat changes to PostgreSQL credentials, application signing or encryption keys and backup credentials as separate rotation or recovery operations; ordinary config apply rejects an in-place change to those already tracked files. Enabling a service may mount a newly provisioned file.
- **Returning to earlier files.** For a failed apply or a rollback, provide the approved files matching the earlier revision, then use `recover` or `config rollback` as appropriate. When necessary files are missing, replaced or revoked, the CLI leaves recovery open. Use the incident procedure and never restore revoked credentials. An older snapshot that only recorded TLS lacks proof of its other files; review its settings as a new draft to establish a complete baseline before using automatic rollback.

For mode-specific settings and the external proxy cutover procedure, see [Ingress configuration](V2_DEPLOYMENT.md#select-ingress-for-each-browser-facing-listener).

## Diagnose and recover a listener

`sudo vpnshop status` shows the applied configuration, draft, project containers and pending operation. `sudo vpnshop doctor` adds host interface and port checks, Docker network/IPAM overlaps, effective CPU and memory limits, PostgreSQL settings, and local listener probes. Read each result independently:

```text
Configuration            settings and topology policy accepted
public-edge bind         100.80.10.1:18080 · external-http
public-edge interface    ERROR: configured address is absent; restore it before restarting the listener
public-edge served TLS   NOT APPLICABLE
public-edge external access NOT CHECKED: verify from the intended remote client or proxy
Resources db             CPU 1 cores · RAM 512 MiB
```

A healthy container does not establish that its published listener or remote proxy works. Local TCP, application readiness, on-disk certificate, and served leaf certificate are checked separately. A served-leaf match proves certificate identity at that listener; the real external proxy still needs its own TLS verification and client-side check. HTTP ingress requires no internal certificate. Port conflicts combine available system listeners and Docker publications; IPv6 wildcard listeners can also occupy IPv4. Host subnet overlap checks use the available interface addresses and Docker IPAM. Missing optional tools leave the affected check unverified. Docker attachments reports how many configured services were running and checked. The check compares each running container’s actual network names with the rendered Compose topology, using either a short or full Docker ID. A different set of networks or a failed inspection is an error. With no running containers the result is `NOT CHECKED`.

For a missing private IP, restore the configured WireGuard, NetBird, LAN or equivalent interface first. Use `sudo vpnshop restart public-edge`, `sudo vpnshop restart admin-edge` or the applicable Core listener service after the address is present. The command retains the configured bind IP. A targeted restart reports the selected listener's local verification before checking whole-deployment readiness. If another service is unavailable, the command still exits unsuccessfully and points to `doctor`. Check the endpoint from the real proxy before returning traffic. If a pending operation exists, use the existing recovery procedure.

For certificate maintenance, stage approved TLS files in the protected secrets directory, then use `sudo vpnshop config check` and `sudo vpnshop config apply`. The lifecycle refreshes affected mounts and checks that the listener serves the expected leaf before completing. Keep earlier approved files separately for recovery. SMTP or provider credential replacement does not confirm that the external provider accepts the new credential; verify that separately.

## Update, rollback and recovery

```bash
sudo vpnshop update latest --dry-run
sudo vpnshop update latest --attest
sudo vpnshop rollback
sudo vpnshop recover
```

**First upgrade from v2.4.1 to a release containing RTE-07A.** On Single and Core, finish the installed launcher's update with `sudo vpnshop up` and check for `Reconcile monitoring view · OK`, then run `sudo vpnshop doctor`. Follow the same procedure after resuming that upgrade with `recover`. The published launcher installs the new CLI at the end of the update. With unchanged migration history and database image it leaves the old SQL view in place until this additional step. Do not rely on missing-observation alerts before it succeeds. Edge has no local database.

The new launcher reconciles the monitoring view during update, rollback and their recovery after checking migration compatibility. It compares PostgreSQL's actual definition with the selected release and replaces only a differing view under the migrator role. A repeat `up` keeps the existing definition when it matches. For a lock timeout during `up`, resolve the contention and repeat `up`. For an interrupted release operation use `recover` with the pending journal intact. Do not replay grants manually. A rollback to v2.4.1 restores that release's previous missing-observation behavior.

The dry run downloads and validates the archive, renders the target using preflight, checks the active PostgreSQL history and disk space, and prints image differences and operational notes. It does not pull images or change release pointers. Actual update verifies configuration and file contents before confirmation. After confirmation it obtains target images and verifies runtime file ownership before switching releases. Database changes require typing the target version even with `--yes`. The CLI drains known writers and validates an encrypted safety backup before changing the database image or applying migrations. For other changes, Compose reconciles the service configurations without global recreation. The deployment waits for healthchecks and HTTPS readiness. Status may report degraded health until the endpoint is reachable. Keep a known compatible Core/Edge window or follow the maintainer's coordinated sequence.

If interrupted, inspect `vpnshop status` and `state/pending-update`. Keep writers stopped when an unresolved migration or restore is present. `recover` resumes the documented intent, checks real PostgreSQL state, and requires explicit confirmation. `recover --cancel` returns to the old release only if the current pointer, active DB identity and PostgreSQL history still match. A dirty Prisma migration needs a site-specific forward recovery process before retry. A regular rollback only accepts identical applied migration checksums and the same DB image. It preserves the current dataset, external intents, operator config and secrets. An incompatible rollback needs a forward fix or an explicitly approved recovery with potential data loss.

Independent Core/Edge rollback requires both releases to be marked compatible and the current release to declare reverse compatibility with the exact target commit. Otherwise review both releases' notes and run `sudo vpnshop rollback --order core-first` or `sudo vpnshop rollback --order edge-first` on each host in the selected sequence. Type the target version followed by the order when prompted. The CLI checks the local transition and leaves coordination across hosts to the operator.

Lifecycle reconciliation stops and removes inactive containers in the selected Compose project without removing volumes. Turning off the mail overlay stops SMTP delivery and retains the database outbox and internal support events. Re-enabling the overlay starts delivery on the existing queue.

## Backup and restore

`vpnshop backup` uses the existing `logical-local` encrypted backup process and stores the archive and verified metadata in `/opt/vpnshop/backups/<backup-id>/`. With off-site enabled it also runs the existing separate verified S3 logical backup. The local archive metadata records the release, PostgreSQL version, schema, key version, checksum and archive-read result. Keep the matching encryption key and protected copies of config, credentials and TLS material separately. The garbage collector only prunes old installed releases. Use the existing storage retention and PITR process. The logical backup and verification require the backup container's bounded tmpfs to fit the dump. For larger datasets size the backup storage through a reviewed deployment change or use the existing pgBackRest path. See [operations and PITR](operations.md).

`vpnshop restore <backup-id>` accepts a CLI-managed logical archive with compatible PostgreSQL and the exact migration history. It verifies checksum, key and archive before prompting for the literal backup ID. The command removes all project workload containers except PostgreSQL without removing volumes, takes a safety backup, restores into a scratch database, invalidates restored sessions and challenges, suppresses replayable mail and applies verify-first recovery. It swaps database names transactionally and keeps the prior database with connections disabled. Recovery identifies both databases by OID and ends in `awaiting-reconciliation`. The durable journal blocks ordinary lifecycle commands. Removing the workload containers prevents Docker from bringing them back through restart policies.

1. Run `vpnshop status` or `vpnshop doctor` for the retained database name, safety backup and restore ID. If interrupted, run `vpnshop recover` with the original backup ID. It keeps workloads quarantined. If PostgreSQL is stopped, start only the existing DB container locally and resume.
2. Use the PostgreSQL socket inside the DB container for read-only inspection. Restore the safety backup separately on an isolated target to inspect post-backup events. During review `vpnshop admin list` and `vpnshop admin recover` provide local access to existing OWNER accounts. Compare account roles, blocks, password rotations, TOTP and revoked credentials with post-backup records and reapply changes or rotate affected credentials. Reconcile payment and provisioning evidence through the existing [operations procedure](operations.md#восстановление-на-отдельном-стенде).
3. After reconciliation run `sudo vpnshop restore-finish <restore-id>` and type the displayed ID when prompted. Keep panel egress disabled until recovery is complete. The CLI verifies both database identities and the safety backup before starting workloads. If startup fails, it quarantines workloads again. The old database is retained for separate operator cleanup.

Edge has no local database. Use the existing PITR or off-site procedure for other backup formats.

State and history record operation phases, release versions, changed images and backup IDs without secrets. A separate recovery window and verified backups are required for an existing production cutover. Release acceptance and commercial launch gates remain separate. See [release acceptance](release-acceptance.md).

See the [Deployment Flexibility acceptance plan](V2_DEPLOYMENT_ACCEPTANCE.md) for the automated coverage and the checks that require an isolated external environment.
