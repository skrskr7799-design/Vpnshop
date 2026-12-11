# VPNShop V2 · Deployment and configuration

Use the [Master Specification](V2_MASTER_SPEC.md) and [Implementation Plan](V2_IMPLEMENTATION_PLAN.md) for scope and gates. `ops/compose.yml`, the legacy overlays, local staging and existing operational scripts remain available. The V2 modules reuse the existing service definitions with Compose `extends`. The off-site module points to the existing backup overlay. Docker Compose 2.40.3 is the verified local renderer. The modules require Compose support for `extends`, `!reset` and `!override`.

## Select the topology

| Role | Modules | Listeners |
| --- | --- | --- |
| `single` | `core`, `admin`, `edge`, `mode.single` | Storefront and independent admin ingress |
| `core` private | `core`, `admin`, `mode.core`, `link.private` | Private Public API transport and admin ingress |
| `core` public | `core`, `admin`, `mode.core`, `link.public` | mTLS Core Gateway and admin ingress |
| `edge` private/public | `edge`, `mode.edge`, matching `link.edge.*`, optional private Core CA | Storefront ingress |

Public and admin data bridges remain internal and separate. The backup, migration, mailbox, finance and monitoring databases retain their restricted credentials and aliases. No port publishes admin-api, PostgreSQL or metrics. A split Edge has two services, no database bridge and only applicable storefront TLS and transport credentials. Gateway/nginx routes the current public API families, OAuth callbacks and Platega webhook path. Backend authorization and webhook validation remain authoritative.

## Files and preflight

Use the appropriate [Single](../ops/templates/env.single.example), [Core](../ops/templates/env.core.example) or [Edge](../ops/templates/env.edge.example) template for `/opt/vpnshop/config/.env`. Use plain `KEY=value` lines, optionally quoting an entire value, without shell interpolation. The renderer derives internal values. An independently reviewed `release.env` supplies the seven image references as `APPLICATION_IMAGE`, `MIGRATOR_IMAGE`, `DATABASE_IMAGE`, `BACKUP_IMAGE`, `WEB_IMAGE`, `ADMIN_IMAGE` and `EDGE_IMAGE` with immutable `@sha256:` refs. The renderer needs only the images used by the role and overlays. PASS 02 packages this file. See [operator CLI](V2_OPERATIONS.md) and [release process](RELEASE_PROCESS.md).

Provision each required file under `/opt/vpnshop/secrets/` using [secrets.list](../ops/templates/secrets.list). For example, the database gets the restricted-role passwords as UID/GID 999, the Node processes get their own URLs and keys as 1000, and the Nginx TLS files belong to 101. Percent-encode special characters in URL usernames/passwords, generate independent session keys, and provision distinct copies of locally terminated TLS certificates for the monitoring UID. On a split Core, the internal exporter reports its administrative certificate; monitor the storefront certificate directly at the remote endpoint. Prepare a distinct client CA for the gateway and issue a dedicated client certificate to the Edge.

Run the entrypoint with Python, Docker Compose and OpenSSL available. To inspect names, scopes and ports without exposing file contents:

```bash
python3 ops/scripts/preflight.py --role single --release-env /absolute/path/release.env --render
```

The same script dispatches Compose only after preflight. Its project is fixed at `vpnshop-<role>`. The stable Compose project directory is `ops/` in this checkout. For a **disposable staging installation**, bring up db, run the one-shot migrator after verifying the backup/state, then start the selected app services:

```bash
python3 ops/scripts/preflight.py --role single --release-env /absolute/path/release.env -- up -d --wait db
python3 ops/scripts/preflight.py --role single --release-env /absolute/path/release.env -- run --rm --no-deps migrator
python3 ops/scripts/preflight.py --role single --release-env /absolute/path/release.env -- up -d --wait
```

Use a privileged operator account that can read protected files. Set the directory to 0700 and each regular file to 0400. Compose's file-backed mounts use bind semantics on Linux; Compose `uid`, `gid` and `mode` options cannot change host file ownership. The preflight maps owners using the daemon's namespace if enabled. Install the vetted edge image in the daemon before this check. A remote daemon or a daemon with a different filesystem requires checking the paths and identities on its own host. `--disposable` is render-only for synthetic CI fixtures and cannot run Compose operations through preflight. Production release and external readiness approval remain separate from syntax and topology validation.

## Select ingress for each browser-facing listener

The existing role and Compose project stay the same. Configure `PUBLIC_*` on Single or Edge and `ADMIN_*` on Single or Core. Configure `LINK_MODE` and its credentials separately on Core and Edge.

| Ingress value | Published port | Local TLS files | Bind and proxy trust |
| --- | --- | --- | --- |
| `direct` (default) | Existing `*_TLS_PORT`, default 443 | Certificate, key and applicable exporter copy | Existing bind and ACL policy. The browser connects directly with TLS. |
| `external-http` | `PUBLIC_HTTP_PORT` (default 18080), `ADMIN_HTTP_PORT` (default 18081) | None for this ingress | Specific loopback or private address. Set `*_TRUSTED_PROXIES`. Browser TLS ends at the external proxy. |
| `external-https` | Existing `*_TLS_PORT`, default 443 | Certificate, key and applicable exporter copy | Specific address. Set `*_TRUSTED_PROXIES`. The external proxy verifies the upstream TLS certificate and SNI. |

Ports are TCP 1–65535 and independent of the public HTTPS port. Inactive inputs such as the former External trust list and the unused port are ignored. Remove any keys unsupported by the older target release before a release downgrade. HTTP skips certificate mounts, validation and exporter metrics for that listener. Existing files may stay in the protected secrets directory for a later return to TLS. Public Link certificates continue to be required for Public Link. Keep `PUBLIC_ORIGIN` and `ADMIN_ORIGIN` on their established HTTPS origins. External Edge defaults to `https://PUBLIC_HOST`; set `PUBLIC_ORIGIN` explicitly if the browser uses a non-default HTTPS port, and match the Core setting. A listener change with the same public origins and application secrets does not change the WebAuthn RP ID or cookie scope.

**Local HTTP example on Single.** The external proxy listens on HTTPS and connects to `127.0.0.1:18080` and `127.0.0.1:18081`. Use the verified socket source in each trust setting. The loopback value below applies when Docker preserves that source.

```dotenv
PUBLIC_HOST=shop.example.test
PUBLIC_ORIGIN=https://shop.example.test
PUBLIC_INGRESS_MODE=external-http
PUBLIC_BIND_IP=127.0.0.1
PUBLIC_HTTP_PORT=18080
PUBLIC_TRUSTED_PROXIES=127.0.0.1
ADMIN_HOSTNAME=admin.example.test
ADMIN_ORIGIN=https://admin.example.test
ADMIN_INGRESS_MODE=external-http
ADMIN_BIND_IP=127.0.0.1
ADMIN_HTTP_PORT=18081
ADMIN_TRUSTED_PROXIES=127.0.0.1
ADMIN_ACCESS_MODE=public
ADMIN_CLIENT_CIDRS=198.51.100.14/32
```

**Check the Local socket source.** Run `vpnshop up`, then send one request to the local listener with the canonical Host header and no forwarding headers, for example `curl -i -H 'Host: shop.example.test' http://127.0.0.1:18080/`. Expect 403. If Docker translates loopback, inspect the scoped log via `sudo docker logs --tail 20 vpnshop-single-public-edge-1`. The `untrusted-ingress-peer` event shows the socket source and contains no claimed client IP, URL or forwarding header. Run the same test from the proxy's actual execution context. Set only the verified address after confirming that untrusted peers cannot reach the listener under that same address. An old Docker engine, userland proxy, rootless port driver or containerized reverse proxy can change that boundary. A shared source requires host/firewall or network isolation before trusting it. Loopback is a boundary against remote peers; host users and processes allowed to reach the listener are part of that boundary. Never trust the entire Docker bridge to make a local connection work. The peer setting takes comma-separated addresses or bounded CIDRs (IPv4 /24, IPv6 /64 or narrower). Prefer exact IPs.

**Remote HTTP example.** Use `100.80.10.1` for each applicable `*_BIND_IP`, `100.80.10.2` for `*_TRUSTED_PROXIES`, and the same ports and HTTPS origins as above. On the external host change the relevant `proxy_pass` targets to `100.80.10.1`. NetBird, WireGuard and other protected paths use the same settings. Restrict the published TCP ports to the intended proxy at the host or private network boundary, accounting for Docker's forwarded packets. Xray may continue using the shop server's public port 443. The proxy host needs only the reverse proxy and network access, with no MZT Shop data or credentials. Public traffic still terminates at the external proxy. For mixed ingress, configure the other listener as Direct and supply its existing TLS files and bind settings.

**External Nginx example.** Configure a normal TLS vhost for each public domain. This example assumes Nginx is the first trusted public proxy. Use the equivalent sanitization at the first trusted hop if another proxy precedes it.

Add the log format in Nginx's `http` context. Select it explicitly for both HTTP redirect/ACME vhosts and both HTTPS vhosts. Check any inherited `location` overrides, log shippers and WAF/CDN rules independently.

```nginx
# In http {}.
map $upstream_http_x_mzt_edge_request_id $mzt_edge_id {
    default "-";
    "~^[a-f0-9]{32}$" $upstream_http_x_mzt_edge_request_id;
}
log_format mzt_external escape=json
    '{"timestamp":"$time_iso8601","service":"external-nginx","requestId":"$request_id",'
    '"edgeRequestId":"$mzt_edge_id","status":$status,"duration":$request_time,'
    '"upstreamStatus":"$upstream_status","connect":"$upstream_connect_time",'
    '"headers":"$upstream_header_time","upstreamDuration":"$upstream_response_time"}';

# In each relevant server {}.
access_log /var/log/nginx/mzt-access.json mzt_external;
error_log /dev/null emerg;
```

The raw Nginx error log can include request paths and query strings even when the access format is safe. This reference discards raw per-vhost request errors. Use `nginx -t` and local service startup diagnostics for configuration and certificate issues. Keep ACME challenge serving or redirects in their existing locations and use the safe format there too. Omit request lines, URLs, client addresses, query parameters, referrers and credential headers from external logs and log shipping. Embedded Nginx cannot control what the external proxy records.

```nginx
# In the shop.example.test TLS server.
location / {
    proxy_pass http://127.0.0.1:18080;
    proxy_set_header Host shop.example.test;
    proxy_set_header X-Forwarded-Proto https;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Real-IP "";
    proxy_set_header X-Forwarded-Host "";
    proxy_set_header Forwarded "";
    proxy_set_header X-Request-ID $request_id;
}

# In the admin.example.test TLS server. Replace the example allowlist.
location / {
    allow 198.51.100.14;
    deny all;
    proxy_pass http://127.0.0.1:18081;
    proxy_set_header Host admin.example.test;
    proxy_set_header X-Forwarded-Proto https;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Real-IP "";
    proxy_set_header X-Forwarded-Host "";
    proxy_set_header Forwarded "";
    proxy_set_header X-Request-ID $request_id;
}
```

Always overwrite `X-Forwarded-For` with one validated client address. Use the canonical Host authority (include the public HTTPS port if nonstandard). The embedded Nginx checks the socket peer before using the claimed address. The admin ACL then checks the recovered client address independently. Keep the embedded ACL even if the external vhost also has an ACL. The embedded edge generates its own correlation ID and returns it in `X-MZT-Edge-Request-ID`. The external log records both IDs. A missing edge ID means the external proxy did not receive a trusted edge response. Correlate the edge ID to `requestId` in the edge log and `correlationId` in the adjacent API log. Each hop generates its own ID.

**External HTTPS.** Set `*_INGRESS_MODE=external-https` and select an upstream TLS port, e.g. `PUBLIC_TLS_PORT=18443`. Provide the corresponding local certificate, key and monitoring copy. Keep the forwarding directives above and replace the upstream transport with:

```nginx
proxy_pass https://100.80.10.1:18443;
proxy_ssl_server_name on;
proxy_ssl_name shop.example.test;
proxy_ssl_verify on;
proxy_ssl_verify_depth 3;
proxy_ssl_trusted_certificate /etc/nginx/trust/shop-upstream-ca.pem;
```

Use the trusted CA that issued the matching upstream certificate. Repeat with the admin hostname, certificate and CA as applicable. Never use the listener IP as the TLS name unless it is also the configured certificate name.

**Readiness and failures.** `vpnshop doctor` distinguishes the local listener and internal application routing from external reachability. A direct host probe of an External listener must receive 403; an internal-only probe confirms storefront routing to the app/Core and frontend, while the admin API keeps its existing container readiness check. Verify the real domain from both an allowed and a disallowed client. External proxy/DNS outages do not change local configuration or require restarting the database. If the private interface itself is missing, restore the configured address and run `vpnshop restart public-edge` or `vpnshop restart admin-edge` for the affected listener. No replacement address is selected automatically. For an existing installation inspect `vpnshop config diff`, then use `vpnshop config apply` and verify the public origin from the outside before changing traffic. Schedule a maintenance window when a port change or replacement edge requires it. See the [configuration lifecycle and recovery](V2_OPERATIONS.md#configuration-lifecycle).

## Host policy for listeners and egress

- **Single:** storefront defaults to loopback on 443. Select a dedicated public interface or configure the host ingress deliberately. Admin remains separate. Both origins must match their requested TLS names.
- **Core/private:** bind `CORE_LISTEN_IP` to the local RFC1918, CGNAT or ULA interface, with `CORE_API_PORT` defaulting to 3000. Edge uses its exact private `CORE_API_ADDR` (bracket IPv6). Limit inbound packets on the published port to `EDGE_PEER_IP` at the host. Verify the observed source inside Public API after Docker NAT. An exact `CORE_PROXY_PEER_IP` override is available if NAT changes it. If a shared NAT/proxy collapses untrusted sources to the same address, isolate the trusted sender with the host firewall or use public mTLS before enabling forwarding trust. Private IPv6 needs a functioning host IPv6/firewall/port-publish path. Protect private transport against untrusted interception.
- **Core/public:** bind the gateway and restrict ingress to the expected Edge address. Set `CORE_API_ALLOWED_IP` to the exact source as observed by Nginx. The raw Edge peer and observed allowlist address may differ when NAT is involved. Edge uses an HTTPS upstream, sends its client key pair and verifies `CORE_API_HOST` using the OS trust store or the optional `core_gw_ca`. The gateway accepts only a client presenting a valid chain from `core_gw_client_ca` and reconstitutes forwarding from the authenticated Edge's single client-address header. Browser forwarding headers are overwritten at the storefront. Match the Core's `PUBLIC_ORIGIN` to the actual storefront origin across machines. A trusted CA and a valid local setting do not establish that the firewall is applied.
- **Direct admin:** `private` binds a private management interface with explicit CIDRs. `local` binds loopback for an SSH tunnel and still requires effective CIDRs. For a NATed request, include only the observed trusted host address needed by the tunnel. `public` can use a bounded CIDR list or the explicit value `ADMIN_CLIENT_CIDRS=internet`. Empty ACLs are rejected in every mode. The existing rate limits and identity, TOTP and step-up checks still run.
- **Firewall:** enforce ingress on actual published paths. On rootful Docker this generally means filtering forwarded packets (for example `DOCKER-USER` on the iptables backend, or the corresponding nftables chain) in addition to host INPUT policy. On a userland/rootless proxy verify the actual source and ingress path. Apply separate IPv4/IPv6 constraints and test from both an authorized and unauthorized peer before opening a listener. A bridge or an IP allowlist variable alone is not a host firewall.
- **Optional egress:** SMTP gives only notifications a bridge. OAuth gives only Public API a bridge and requires each selected client ID/secret pair. Telegram additionally requires the verified OIDC gate. Panel egress is only the existing explicit staging revision mode with pinned panel compatibility. Off-site storage extends the backup/database topology. Restrict these bridges at the host to the approved DNS resolver and destinations/ports, block access to metadata and management subnets and verify allowed and denied flows. Private listener bridges disable Docker masquerading and still require this host policy. With SMTP disabled, the notifications process remains inactive and auth and support do not enqueue email. Support events remain available in the customer account and staff queue. See [authentication and support](V2_AUTHENTICATION_SUPPORT.md) for provider switches and SMTP behavior.

## Backup and legacy cutover

Set `MZT_ENABLE_LOCAL_BACKUP=1` and provision `backup_url` and `logical_key` for the on-demand `logical-local` service. It makes an encrypted logical dump, verifies its checksum and decryptability, and saves it in the separate `local-backups` volume. Run with `-- run --rm logical-local`. Local copies are not off-site disaster recovery. Set `MZT_ENABLE_OFFSITE=1` with the documented S3 and pgBackRest inputs for continuous WAL and the existing verified off-site workflow. Initialize and test the stanza/backup before relying on it. Retain the existing schedules and restore drills from [Operations](operations.md).

The V2 key `pgdata` still mounts at `/state/db`; volume identity also depends on the Compose project. The legacy process might use another project name. Starting V2 with the new project name is **a new deployment** and is not a migration procedure. Before cutover capture the installed project and exact volume IDs, verify a restorable encrypted backup, rehearse attaching/importing the existing data on an isolated host and keep the old compose/volumes available. Maintenance downtime, production migration and rollback are separate approved operations. Never replace the active DB volume by starting the new project blindly.

## Acceptance checks

`python3 ops/scripts/test_v2_compose.py -v` renders and checks all roles and overlays and rejects invalid inputs. `python3 ops/scripts/v2_tls_smoke.py` uses isolated Docker networks and test CAs. By default it builds a disposable test image from the pinned Nginx base and the current configs. CI uses `MZT_V2_EDGE_IMAGE` to exercise the actual built image. End-to-end provider, VPN/ACL, off-site storage and existing server cutover remain staging gates. See [release acceptance](release-acceptance.md) for known CRITICAL findings and existing commercial gates.


### DF-05 field acceptance still required

Validate the real two-host private path with an authorized and an unauthorized peer, including both administrative and customer access. Record the actual Docker socket peer across rootful and applicable rootless/NAT or IPv6 configurations. Check isolation when a NAT path collapses two sources, reboot with the private interface unavailable, restore the interface and verify access, and test TLS and physical WebAuthn under unchanged browser origins. Compose rendering and disposable CI do not count as evidence for those field scenarios.

### Follow-up acceptance

The DF-04 disposable test stops the selected Compose project with a corrupt applied file and checks that an unrelated project keeps running. It also exercises a missing private address returning on a running test host. A real reboot with the private interface arriving late remains DF-05 acceptance.

DF-05 must exercise a verified standalone installation kit with the installed VPNShop CLI, real Runtime, Docker Compose and file-backed secrets, including first installation, config apply, ingress switching, rollback and interrupted recovery. The disposable Compose fixture isolates lifecycle transitions; the full installed-kit scenario remains a separate acceptance test.
