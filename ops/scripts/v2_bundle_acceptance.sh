#!/usr/bin/env bash
# Run only on an exclusive, disposable GitHub-hosted Ubuntu runner.
set -Eeuo pipefail
[[ ${GITHUB_ACTIONS:-} == true && ${RUNNER_ENVIRONMENT:-} == github-hosted ]]
root=/opt/vpnshop
cli=/usr/local/bin/vpnshop
harness=$PWD/ops/scripts/v2_bundle_acceptance.py
fixtures=$PWD/ops/scripts
previous=v2.3.0
candidate=v99.0.0
notes_args=()
patch=false
runtime_probe=false
published_sha=5f02cfb4cedee243a92fa2d5528599ce1c0aeea6
if [[ ${1:-} == --v2.4.1 ]]; then
  previous=v2.4.0
  candidate=v2.4.1
  patch=true
  notes_args=(--notes "$PWD/docs/releases/V2.4.1_RELEASE_NOTES.json")
elif [[ ${1:-} == --runtime-probe ]]; then
  previous=v2.4.1
  patch=true
  runtime_probe=true
  published_sha=b20a184bf932003954b3fecfa6f76340f978a7a4
  notes_args=(--notes "$PWD/ops/scripts/runtime_probe_fixture_notes.json")
fi
port=18443
admin_port=18444
origin=https://public.mzt.test:$port
tmp=$(mktemp -d)
umask 077
trap 'echo "::error::Standalone deployment acceptance failed at line $LINENO (caller ${BASH_LINENO[0]:-main})"' ERR
[[ ! -e $root && ! -e $cli ]]
# The CI image permits shared tool installation. The packaged CLI requires
# protected root-owned parents; prepare just these directories on this VM.
for directory in /opt /usr/local/bin; do
  [[ -d $directory && ! -L $directory ]]
  sudo -n chown root:root "$directory"
  sudo -n chmod go-w "$directory"
done
# v2.3.0 relied on the umask. Use a conventional protected parent for that
# historical launcher, then explicitly exercise a permissive default ACL with
# the current launcher during the fresh install.
sudo -n setfacl -k /opt
[[ -z $(docker ps -aq --filter label=com.docker.compose.project=vpnshop-single) ]]
[[ -z $(docker volume ls -q --filter label=com.docker.compose.project=vpnshop-single) ]]
registry=
proxy=
phase=preparation
cleanup() {
  local status=$1 line=$2
  if [[ $status != 0 ]]; then
    printf '::error title=Standalone acceptance phase::%s failed at line %s\n' "$phase" "$line"
    # Preserve the failure and expose only project-local process state. Compare
    # Docker's listing with inspect without dumping environment, labels or logs.
    while read -r cid service state; do
      [[ $cid =~ ^[0-9a-f]{64}$ && $service =~ ^[A-Za-z0-9_.-]+$ ]] || continue
      details=$(docker inspect --format 'actual={{.State.Status}} exit={{.State.ExitCode}} oom={{.State.OOMKilled}} restarts={{.RestartCount}}' "$cid") || details=unavailable
      printf 'Project workload %s listed=%s %s\n' "$service" "$state" "$details"
      if [[ $state != exited || $details != 'actual=exited exit=0 '* ]]; then
        printf '::notice title=Project workload %s::listed=%s %s\n' "$service" "$state" "$details"
      fi
    done < <(docker ps --all --no-trunc --filter label=com.docker.compose.project=vpnshop-single \
      --format '{{.ID}} {{.Label "com.docker.compose.service"}} {{.State}}')
    for state_file in "$root/state/role" "$root/state/last-successful-release" "$root/state/pending-update"; do
      if sudo -n test -f "$state_file"; then
        case "$state_file" in
          */pending-update) sudo -n jq -c '{operation, phase, source, target}' "$state_file" ;;
          *) sudo -n head -n1 "$state_file" ;;
        esac
      fi
    done
  fi
  if [[ -n $proxy ]]; then docker rm -f "$proxy" >/dev/null || true; fi
  if [[ -n $registry ]]; then docker rm -f "$registry" >/dev/null || true; fi
}
trap 'cleanup "$?" "$LINENO"' EXIT
heading() { phase=$*; printf '\n::group::%s\n' "$*"; }
end() { echo '::endgroup::'; }
vp() {
  local status
  if sudo -n "$cli" "$@" >"$tmp/cli-operation.log" 2>&1; then
    cat "$tmp/cli-operation.log"
  else
    status=$?
    cat "$tmp/cli-operation.log"
    if [[ ${EXPECTED_FAILURE:-0} != 1 ]]; then
      sed -En 's@^MZT / VPNSHOP · (ERROR|PREFLIGHT) · @::error title=Standalone CLI::@p' "$tmp/cli-operation.log"
    fi
    return "$status"
  fi
}
container() {
  docker ps -aq --filter "label=com.docker.compose.project=${test_project:-vpnshop-single}" \
    --filter "label=com.docker.compose.service=$1" --filter label=com.docker.compose.oneoff=False
}
set_setting() {
  sudo -n sed -i "/^$1=/d" "$root/config/.env"
  printf '%s=%s\n' "$1" "$2" | sudo -n tee -a "$root/config/.env" >/dev/null
}
expect_error() {
  local message=$1
  shift
  if EXPECTED_FAILURE=1 "$@" >"$tmp/failure" 2>&1; then
    echo "Command unexpectedly succeeded: $*"
    return 1
  fi
  grep -F -- "$message" "$tmp/failure" || { cat "$tmp/failure"; return 1; }
}
fingerprint() {
  sudo -n openssl x509 -in "$1" -noout -fingerprint -sha256
}
tls_material() {
  local scope=$1 generation=$2 key="$1"_key
  [[ $scope != admin ]] || key=admin_tls_key
  openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj "/CN=$scope.mzt.test" \
    -addext "subjectAltName=DNS:$scope.mzt.test" -keyout "$tmp/$scope-$generation.key" \
    -out "$tmp/$scope-$generation.crt" 2>/dev/null
}
install_tls() {
  local scope=$1 generation=$2 key="$1"_key
  [[ $scope != admin ]] || key=admin_tls_key
  sudo -n install -m 0400 -o 101 -g 101 "$tmp/$scope-$generation.crt" "$root/secrets/${scope}_cert"
  sudo -n install -m 0400 -o 101 -g 101 "$tmp/$scope-$generation.key" "$root/secrets/$key"
  sudo -n install -m 0400 -o 1000 -g 1000 "$tmp/$scope-$generation.crt" "$root/secrets/monitor_${scope}_cert"
}
origins() {
  set_setting MZT_DEPLOY_ENV staging
  set_setting PUBLIC_HOST public.mzt.test
  set_setting PUBLIC_ORIGIN "https://public.mzt.test:$port"
  set_setting PUBLIC_TLS_PORT "$port"
  set_setting ADMIN_HOSTNAME admin.mzt.test
  set_setting ADMIN_ORIGIN "https://admin.mzt.test:$admin_port"
  set_setting ADMIN_BIND_IP 127.0.0.1
  set_setting ADMIN_CLIENT_CIDRS '127.0.0.1/32,172.30.74.1/32'
  set_setting ADMIN_ACCESS_MODE local
  set_setting ADMIN_TLS_PORT "$admin_port"
}
sql() { docker exec -i "$(container db)" psql -U postgres -d vpnshop -XqAt -v ON_ERROR_STOP=1 "$@"; }
source "$fixtures/monitor_acceptance.sh"
db_fingerprint() { sql -c "SELECT md5(string_agg(id || checksum, ',' ORDER BY id)) FROM \"_prisma_migrations\""; }
protected() {
  for service in db public-api worker billing; do
    docker inspect --format '{{.Id}} {{.State.StartedAt}}' "$(container "$service")"
  done
  [[ -z $(container notifications) ]]
  docker volume ls -q --filter label=com.docker.compose.project=vpnshop-single
  db_fingerprint
  controls
  sudo -n sha256sum "$root/secrets/web_jwt" "$root/secrets/web_cookie" "$root/secrets/admin_key"
}
controls() {
  sql <"$fixtures/../backup/control-totals.sql"
  sql -c "SELECT id FROM \"SessionFamily\" WHERE \"userId\"='df5-user' AND \"revokedAt\" IS NULL ORDER BY id"
}
config_state() { sudo -n jq -er .active "$root/state/applied-config"; }
requests() {
  curl --noproxy '*' --silent --show-error --max-time 10 -o /dev/null -w '%{http_code}' "$@"
}
get_public() {
  local route=$1
  shift
  requests --cacert "$tmp/public-old.crt" --resolve "public.mzt.test:$port:127.0.0.1" \
    "$origin/$route" "$@"
}

start_proxy() {
  local upstream=$1 tls=$2 peer=198.51.100.15 admin_server=
  mkdir -p "$tmp/proxy"
  if $patch; then
    peer=127.0.0.1
    cp "$tmp/admin-old.crt" "$tmp/admin-old.key" "$tmp/proxy/"
    admin_server=$(cat <<NGINX
  server {
    listen 127.0.0.1:$admin_port ssl;
    ssl_certificate /fixture/admin-old.crt;
    ssl_certificate_key /fixture/admin-old.key;
    location / {
      proxy_pass http://127.0.0.1:18081;
      proxy_set_header Host admin.mzt.test:$admin_port;
      proxy_set_header X-Forwarded-Proto https;
      proxy_set_header X-Forwarded-For 127.0.0.1;
      proxy_set_header X-Real-IP "";
      proxy_set_header Forwarded "";
    }
  }
NGINX
)
  fi
  cp "$tmp/public-old.crt" "$tmp/public-old.key" "$tmp/proxy/"
  cat >"$tmp/proxy/nginx.conf" <<NGINX
pid /tmp/acceptance-nginx.pid;
error_log stderr;
events {}
http {
  access_log off;
  client_body_temp_path /tmp/acceptance-client;
  proxy_temp_path /tmp/acceptance-proxy;
  fastcgi_temp_path /tmp/acceptance-fastcgi;
  scgi_temp_path /tmp/acceptance-scgi;
  uwsgi_temp_path /tmp/acceptance-uwsgi;
  server {
    listen 127.0.0.1:$port ssl;
    ssl_certificate /fixture/public-old.crt;
    ssl_certificate_key /fixture/public-old.key;
    location / {
      proxy_pass $upstream;
      proxy_set_header Host public.mzt.test:$port;
      proxy_set_header X-Forwarded-Proto https;
      proxy_set_header X-Forwarded-Host public.mzt.test:$port;
      proxy_set_header X-Forwarded-For $peer;
      proxy_set_header X-Real-IP "";
      $tls
    }
  }
  $admin_server
}
NGINX
  local edge_image
  edge_image=$(docker inspect --format '{{.Config.Image}}' "$(container public-edge)")
  proxy=$(docker run -d --network host --user "$(id -u):$(id -g)" --cap-drop ALL \
    --security-opt no-new-privileges --entrypoint nginx -v "$tmp/proxy:/fixture:ro" "$edge_image" \
    -g 'daemon off;' -c /fixture/nginx.conf)
  if ! curl --noproxy '*' --retry 5 --retry-connrefused --max-time 10 --silent --show-error --fail \
      --resolve "public.mzt.test:$port:127.0.0.1" --cacert "$tmp/public-old.crt" \
      "https://public.mzt.test:$port/api/ready" >/dev/null; then
    docker logs --tail 8 "$proxy" 2>&1 | sed 's/^/::error title=Isolated reverse proxy::/'
    return 1
  fi
}
stop_proxy() { docker stop "$proxy" >/dev/null; docker rm "$proxy" >/dev/null; proxy=; }

admin_http() {
  curl --noproxy '*' --silent --show-error --max-time 10 --fail-with-body \
    --cacert "$tmp/admin-old.crt" --resolve "admin.mzt.test:$admin_port:127.0.0.1" \
    -H "Origin: https://admin.mzt.test:$admin_port" -H 'Content-Type: application/json' \
    "$@"
}

configure_patch() {
  set_setting PASSKEY_CUSTOMER_ENABLED true
  set_setting PASSKEY_STAFF_ENABLED true
  set_setting TELEGRAM_CLIENT_ID 123456789
  set_setting TELEGRAM_AUTH_ENABLED true
  set_setting TELEGRAM_OIDC_VERIFIED true
  set_setting MZT_ENABLE_OAUTH_EGRESS 1
  for scope in PUBLIC ADMIN; do set_setting "${scope}_INGRESS_MODE" external-http; done
  set_setting PUBLIC_HTTP_PORT 18080
  set_setting ADMIN_HTTP_PORT 18081
  set_setting PUBLIC_TRUSTED_PROXIES 192.0.2.10
  set_setting ADMIN_TRUSTED_PROXIES 192.0.2.10
  printf '%s\n' RESOURCE_PROFILE=small | sudo -n tee "$root/config/resources.env" >/dev/null
  sudo -n chmod 0600 "$root/config/resources.env"
  openssl rand -hex 32 >"$tmp/telegram-fixture"
  sudo -n install -m 0400 -o 1000 -g 1000 "$tmp/telegram-fixture" "$root/secrets/telegram_client_secret"
}

bring_up_patch_proxy() {
  local scope zone upstream browser_port peer
  for scope in PUBLIC ADMIN; do
    if [[ $scope == PUBLIC ]]; then
      zone=public; upstream=18080; browser_port=$port
    else
      zone=admin; upstream=18081; browser_port=$admin_port
    fi
    [[ $(requests -H "Host: $zone.mzt.test:$browser_port" "http://127.0.0.1:$upstream/") == 403 ]]
    peer=$(docker logs "$(container "$zone-edge")" 2>&1 |
      jq -Rrs 'split("\n") | map(fromjson? | select(.event=="untrusted-ingress-peer") | .peer) | last // empty')
    [[ -n $peer ]]
    set_setting "${scope}_TRUSTED_PROXIES" "$peer"
  done
  vp config apply --yes
  start_proxy http://127.0.0.1:18080 ''
}

seed_patch_owner() {
  local target="https://admin.mzt.test:$admin_port/api/auth"
  openssl rand -hex 24 >"$tmp/owner-password"
  vp admin bootstrap --username release-owner --password-stdin <"$tmp/owner-password"
  jq -n --rawfile password "$tmp/owner-password" '{username:"release-owner",password:($password|rtrimstr("\n"))}' >"$tmp/owner-login"
  admin_http --data-binary @"$tmp/owner-login" "$target/login" >"$tmp/owner-stage"
  jq -e '.step == "enroll_2fa"' "$tmp/owner-stage" >/dev/null
  jq '{stageToken}' "$tmp/owner-stage" >"$tmp/owner-start"
  admin_http --data-binary @"$tmp/owner-start" "$target/2fa/enroll/start" >"$tmp/owner-totp"
  python3 "$fixtures/totp_fixture_payload.py" "$tmp/owner-start" "$tmp/owner-totp" >"$tmp/owner-confirm"
  admin_http -c "$tmp/owner.cookies" --data-binary @"$tmp/owner-confirm" "$target/2fa/enroll/confirm" >/dev/null
  sql <"$fixtures/v241_release_acceptance.sql"
}

check_patch_access() {
  local target="https://admin.mzt.test:$admin_port/api"
  admin_http -b "$tmp/owner.cookies" "$target/me" |
    jq -e '.user.role == "OWNER" and .security.enrolled and .security.policy == "required"' >/dev/null
  admin_http -b "$tmp/owner.cookies" "$target/auth/staff-passkeys" |
    jq -e '.items | length == 1 and .[0].label == "Patch persistence fixture"' >/dev/null
  curl --noproxy '*' -fsS --cacert "$tmp/public-old.crt" --resolve "public.mzt.test:$port:127.0.0.1" \
    -b "$tmp/customer.cookies" "$origin/api/auth/passkeys" |
    jq -e '.items | length == 1 and .[0].label == "Patch persistence fixture"' >/dev/null
  curl --noproxy '*' -fsS --cacert "$tmp/public-old.crt" --resolve "public.mzt.test:$port:127.0.0.1" \
    "$origin/api/auth/oauth/providers" | jq -e '.providers.telegram' >/dev/null
  [[ $(get_public api/ready) == 200 ]]
  check_session
}

schema_snapshot() {
  docker exec "$(container db)" pg_dump -U postgres --schema-only vpnshop |
    sed '/^\\restrict /d; /^\\unrestrict /d'
}
patch_snapshot() {
  db_identity
  db_fingerprint
  controls
  sudo -n sha256sum "$root/state/applied-config"
  docker volume ls -q --filter label=com.docker.compose.project=vpnshop-single | sort
  if $runtime_probe; then
    # Check the changed view separately against the exact target definition.
    # Keep all owners, policies and ACLs in this comparison.
    schema_snapshot | sed '/^CREATE VIEW public.mzt_operational_metrics /,/;$/d' | sha256sum
  else
    schema_snapshot | sha256sum
  fi
  sudo -n find "$root/secrets" "$root/state/config-revisions/$(config_state)" -type f -print0 |
    sort -z | sudo -n xargs -0 sha256sum
  sql <<'SQL'
SELECT 'staff', md5(to_jsonb(t)::text) FROM "StaffCredential" t WHERE username='release-owner';
SELECT 'totp', md5(to_jsonb(t)::text) FROM "AdminTotp" t;
SELECT 'admin-session', id, "factorVerified", policy FROM "AdminSession" WHERE "revokedAt" IS NULL;
SELECT 'customer-session', id, "userId" FROM "Session" WHERE "revokedAt" IS NULL ORDER BY id;
SELECT 'keys', md5(to_jsonb(t)::text) FROM "PasskeyCredential" t ORDER BY id;
SELECT 'identity', md5(to_jsonb(t)::text) FROM "AuthIdentity" t ORDER BY id;
SQL
}

heading "Published $previous, verified install, and baseline data"
# Exercise the same predecessor path as production publication, with the actual
# attested historical archive, before pulling any images or installing it.
mkdir "$tmp/previous"
PYTHONDONTWRITEBYTECODE=1 PYTHONPATH="$fixtures" python3 - "$previous" "$tmp/previous" <<'PYTHON'
from pathlib import Path
import sys
from v2_release import previous_release, git
history, images, source = previous_release(sys.argv[1], Path(sys.argv[2]), git("rev-parse", "HEAD"))
assert history and len(images) == 7 and source
print("Production predecessor reader: verified published archive, manifest and ancestry.")
PYTHON
gh release download "$previous" -R skrskr7799-design/Vpnshop --dir "$tmp/previous" \
  --pattern 'vpnshop.sh*'
(cd "$tmp/previous" && sha256sum -c ./*.sha256)
mkdir "$tmp/predecessor"
tar -xzf "$tmp/previous/vpnshop-deploy-$previous.tar.gz" -C "$tmp/predecessor"
for image in $(jq -r '.images[].reference' "$tmp/predecessor/release-images.json"); do
  docker pull "$image"
done
if $patch; then
  PYTHONDONTWRITEBYTECODE=1 PYTHONPATH="$fixtures" python3 - "$tmp/predecessor" "$published_sha" <<'PY_PLAN'
from pathlib import Path
import sys
from release_bundle import manifest
from v2_release import fingerprints, migration_history, verify_registry
env, history, metadata = manifest(Path(sys.argv[1]))
assert env["GIT_SHA"] == sys.argv[2] and history == migration_history()
current = fingerprints()
reuse = sorted(name for name, previous in metadata["images"].items() if previous["fingerprint"] == current[name])
assert "db" in reuse
for name in reuse:
    assert verify_registry(name, metadata["images"][name]), f"Unable to reuse published image {name}"
print("::notice title=Patch plan::Reuse " + ", ".join(reuse) + "; build " + ", ".join(sorted(current.keys() - set(reuse))) + "; migration history unchanged")
PY_PLAN
  gh attestation verify "$tmp/previous/vpnshop.sh" -R skrskr7799-design/Vpnshop \
    --signer-workflow skrskr7799-design/Vpnshop/.github/workflows/release-images.yml \
    --source-ref refs/heads/main --deny-self-hosted-runners
fi
legacy_archive="$tmp/previous/vpnshop-deploy-$previous.tar.gz"
gh attestation verify "$legacy_archive" -R skrskr7799-design/Vpnshop \
  --signer-workflow skrskr7799-design/Vpnshop/.github/workflows/release-images.yml \
  --source-ref refs/heads/main --deny-self-hosted-runners
# Use the already downloaded and verified bytes. The embedded installer still
# checks the exact SHA before extracting the published artifact.
install_single() {
  sudo -n python3 "$harness" run --archive "$legacy_archive" "$tmp/previous/vpnshop.sh" install "$previous" --role single
  origins
  tls_material admin old
  tls_material public old
  if $patch; then configure_patch; else
    install_tls admin old
    install_tls public old
  fi
  openssl rand -base64 32 | sudo -n sh -c "umask 077; cat > '$root/secrets/logical_key'; chown 999:999 '$root/secrets/logical_key'; chmod 0400 '$root/secrets/logical_key'"
  # Validate the exact publisher-owned layout before the first native launch.
  previous_release="$root/releases/$previous"
  for directory in "$root" "$root/state" "$root/releases" "$root/secrets" "$root/backups" "$root/config" "$previous_release"; do
    owner=$(sudo -n stat -c %u "$directory")
    mode=$(sudo -n stat -c %a "$directory")
    if [[ $owner != 0 ]] || (( 8#$mode & 022 )); then
      printf '::error title=Published layout::%s has owner %s and mode %s\n' "$directory" "$owner" "$mode"
      exit 1
    fi
    [[ $(sudo -n stat -c %F "$directory") == directory ]]
  done
  vp up
  if $patch; then bring_up_patch_proxy; fi
  [[ $(get_public api/ready) == 200 ]]
  jq -nc --arg password "df5-$(openssl rand -hex 24)" \
    '{email:"df5@example.invalid",password:$password,name:"DF5_Fixture"}' >"$tmp/registration"
  [[ $(get_public api/auth/register -H "Origin: $origin" -H 'Content-Type: application/json' \
    --data-binary @"$tmp/registration") == 202 ]]
  sql <"$fixtures/v2_bundle_acceptance.sql"
  jq 'del(.name)' "$tmp/registration" >"$tmp/credentials"
  [[ $(get_public api/auth/login -H "Origin: $origin" -H 'Content-Type: application/json' \
    -c "$tmp/customer.cookies" -D "$tmp/login.headers" --data-binary @"$tmp/credentials") == 200 ]]
  grep -Ei '^set-cookie: vpn_at=' "$tmp/login.headers" | grep -Eqi 'Secure'
  grep -Ei '^set-cookie: vpn_at=' "$tmp/login.headers" | grep -Eqi 'HttpOnly'
  grep -Ei '^set-cookie: vpn_at=' "$tmp/login.headers" | grep -Eqi 'SameSite=Lax'
  check_session() { [[ $(get_public api/me/subscription -b "$tmp/customer.cookies") == 200 ]]; }
  check_session
  controls >"$tmp/predecessor-controls"
  jq -e '.users == 1 and .orders == 1 and .payments == 1 and .ledger == 1 and .allocations == 1
         and .grants == 1 and .jobs == 1' < <(head -n1 "$tmp/predecessor-controls") >/dev/null
  [[ $(wc -l <"$tmp/predecessor-controls") == 2 ]]
  vp backup
  if $patch; then
    seed_patch_owner
    check_patch_access
    sudo -n sha256sum "$cli" | cut -d ' ' -f1 >"$tmp/published-cli"
  else
    [[ ! -e $root/state/applied-config ]]
  fi
}
if ! $runtime_probe || [[ ${PATCH_ROLE:-single} == single ]]; then install_single; fi
end

heading "Build private immutable candidate bundle and upgrade with the predecessor CLI"
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=ghcr.io \
  -addext 'subjectAltName=DNS:ghcr.io,DNS:localhost' \
  -keyout "$tmp/registry.key" -out "$tmp/registry.crt" 2>/dev/null
registry=$(docker run -d --rm -p 127.0.0.1:443:5000 \
  -v "$tmp/registry.crt:/certs/registry.crt:ro" -v "$tmp/registry.key:/certs/registry.key:ro" \
  -e REGISTRY_HTTP_TLS_CERTIFICATE=/certs/registry.crt -e REGISTRY_HTTP_TLS_KEY=/certs/registry.key \
  docker.io/library/registry@sha256:66d78699d82f4e3d727920a71d4eea2fca96629a9179a92e3e5374c93283fdf5)
printf '127.0.0.1 ghcr.io\n' | sudo -n tee -a /etc/hosts >/dev/null
for endpoint in localhost localhost:443 ghcr.io; do
  sudo -n install -d "/etc/docker/certs.d/$endpoint"
  sudo -n install -m 0644 "$tmp/registry.crt" "/etc/docker/certs.d/$endpoint/ca.crt"
done
curl --noproxy '*' --retry 8 --retry-connrefused --retry-all-errors --max-time 5 \
  --silent --show-error --fail --cacert "$tmp/registry.crt" https://ghcr.io/v2/ >/dev/null
if ! python3 "$harness" bundle "$tmp/predecessor" "$tmp/candidate" --version "$candidate" "${notes_args[@]}" >"$tmp/candidate-build.log" 2>&1; then
  cat "$tmp/candidate-build.log"
  tail -10 "$tmp/candidate-build.log" | sed -E 's/[%]/%25/g; s/^/::error title=Local immutable candidate::/'
  exit 1
fi
cat "$tmp/candidate-build.log"
bundle="$tmp/candidate/vpnshop-deploy-$candidate.tar.gz"
db_identity() {
  docker inspect "$(container db)" | jq -c '.[0] | {Id, started: .State.StartedAt, mounts: (.Mounts | sort_by(.Destination))}'
}
update_candidate() {
  if [[ ${1:-plain} == rich ]]; then
    python3 "$harness" preview-pty sudo -n env -u NO_COLOR -u VPNSHOP_PLAIN TERM=xterm-256color \
      python3 "$harness" run --archive "$bundle" "$cli" update "$candidate" --yes | tee "$tmp/update-rich-pty"
    grep -F 'MZT CONTROL / UPDATE' "$tmp/update-rich-pty"
    grep -F '8/8 stages complete' "$tmp/update-rich-pty"
    grep -F 'Update complete' "$tmp/update-rich-pty"
    grep -F 'Verify service readiness' "$tmp/update-rich-pty"
    grep -F 'UPDATE SUMMARY' "$tmp/update-rich-pty"
    grep -F 'RECOMMENDATIONS' "$tmp/update-rich-pty"
    grep -E '[0-9]+/[0-9]+ available · [0-9]+ cached · [0-9]+ pulled' "$tmp/update-rich-pty"
    grep -E 'OK · [0-9]+s' "$tmp/update-rich-pty"
    # The actual source-free candidate launcher runs here, not the predecessor.
    if grep -F 'Update · Verify service readiness' "$tmp/update-rich-pty"; then
      echo '::error::Redundant operation label returned in rich update'
      exit 1
    fi
    return
  fi
  if ! sudo -n python3 "$harness" run --archive "$bundle" "$cli" update "$candidate" --yes \
      >"$tmp/update-launcher.log" 2>&1; then
    cat "$tmp/update-launcher.log"
    sed -En 's@^Acceptance (launcher|preflight) error: @::error title=Standalone upgrade::@p' "$tmp/update-launcher.log"
    return 1
  fi
  cat "$tmp/update-launcher.log"
}
migration_rows() {
  sql -c 'SELECT migration_name,checksum,finished_at IS NOT NULL AND rolled_back_at IS NULL
          FROM "_prisma_migrations" ORDER BY migration_name'
}
assert_history() {
  jq -r 'to_entries|sort_by(.key)[]|.key+"|"+.value+"|t"' "$1" >"$tmp/expected-history"
  migration_rows >"$tmp/actual-history"
  diff -u "$tmp/expected-history" "$tmp/actual-history"
}
business_snapshot() {
  controls
  sql <<'SQL'
SELECT id,email FROM "User" WHERE id='df5-user';
SELECT id,"userId" FROM "Subscription" WHERE id='df5-subscription';
SELECT id,"subscriptionId","orderId","allocationId","startAt","endAt","deviceLimit" FROM "PeriodGrant" WHERE id='df5-period';
SELECT id,"userId",status,amount,currency FROM "Order" WHERE id='df5-order';
SELECT id,"orderId",status,amount,currency FROM "Payment" WHERE id='df5-payment';
SELECT id,"paymentId",kind,"amountMinor",currency FROM "PaymentTransaction" WHERE id='df5-capture';
SELECT id,"orderId","captureId" FROM "OrderAllocation" WHERE id='df5-allocation';
SQL
}
migration_upgrade() {
  local old="$tmp/predecessor/migration-history.json" new="$tmp/target/migration-history.json"
  local delta backup_id archive record
  mkdir "$tmp/target"
  tar -xzf "$bundle" -C "$tmp/target"
  assert_history "$old"
  delta=$(jq -er --slurpfile prior "$old" 'keys - ($prior[0]|keys) | select(length>0) | join(", ")' "$new")
  business_snapshot >"$tmp/business"
  sudo -n sha256sum "$root/config/.env" >"$tmp/settings"
  sudo -n ls "$root/backups" | sort >"$tmp/old-backups"
  local -a launch=(sudo -n python3 "$harness" run --archive "$bundle" "$cli" update "$candidate")
  "${launch[@]}" --dry-run >"$tmp/plan"
  grep -E '^Pending migrations +' "$tmp/plan" | sed -E 's/^Pending migrations +//' | grep -Fx "$delta"
  # --yes covers only the ordinary update. The PTY must see the exact
  # version challenge or the harness fails with an unanswered prompt.
  python3 "$harness" confirm "Type '$candidate' to continue" "$candidate" "${launch[@]}" --yes |
    tr -d '\r' | tee "$tmp/upgrade"
  sudo -n ls "$root/backups" | sort >"$tmp/new-backups"
  backup_id=$(comm -13 "$tmp/old-backups" "$tmp/new-backups")
  [[ $backup_id =~ ^[0-9]{8}T[0-9]{6}Z-[a-f0-9]{12}$ ]]
  grep -F "Verified backup" "$tmp/upgrade" | grep -F "$backup_id"
  grep -F 'Verify backup checksum and compatibility' "$tmp/upgrade"
  archive="$root/backups/$backup_id/dump.gpg"
  record="$root/backups/$backup_id/metadata.json"
  sudo -n jq -e --arg hash "$(sudo -n sha256sum "$archive" | cut -d' ' -f1)" --arg version "$previous" \
    --arg tree "$(sed -n 's/^MIGRATION_TREE=//p' "$tmp/predecessor/release.env")" \
    '.sha256==$hash and .release==$version and .migrationTree==$tree and .verified=="checksum-decryption-toc"' "$record"
  assert_history "$new"
  sudo -n sha256sum -c "$tmp/settings"
  check_session
}
deployment_snapshot() {
  patch_snapshot
  business_snapshot
  sudo -n sha256sum "$root/config/.env" "$cli"
  docker inspect $(docker ps -aq --filter label=com.docker.compose.project=vpnshop-single) |
    jq -cS --arg skip "$1" '[.[]|select(.Config.Labels["com.docker.compose.service"]!=$skip)|
      [.Name,.Id,.Image,.State.StartedAt,.State.Status,.RestartCount]]|sort'
}
assert_web() {
  local ref
  ref=$(sudo -n sed -n 's/^WEB_IMAGE=//p' "$root/releases/$1/release.env")
  [[ $(docker inspect -f '{{.Image}}' "$(container web)") == "$(docker image inspect -f '{{.Id}}' "$ref")" ]]
  [[ $(sudo -n readlink "$root/current") == "releases/$1" ]]
  [[ $(get_public api/ready) == 200 ]]
  check_session
}
if $runtime_probe && [[ ${PATCH_ROLE:-single} == core ]]; then
  monitor_core
  end
  echo '::notice title=Core::Published CLI, view, repeated up, backup, restore and coordinated rollback verified'
  exit 0
fi
if ! $patch; then
  for folder in candidate compatible; do
    (cd "$tmp/$folder" && sha256sum -c ./*.sha256)
    python3 "$fixtures/v2_release.py" scan-bundle "$tmp/$folder"/vpnshop-deploy-*.tar.gz
  done
  gh attestation verify "$tmp/previous/vpnshop.sh" -R skrskr7799-design/Vpnshop \
    --signer-workflow skrskr7799-design/Vpnshop/.github/workflows/release-images.yml \
    --source-ref refs/heads/main --deny-self-hosted-runners
fi
if $patch; then
  (cd "$tmp/candidate" && sha256sum -c ./*.sha256)
  bash -n "$tmp/candidate/vpnshop.sh"
  python3 "$fixtures/v2_release.py" scan-bundle "$bundle"
  patch_snapshot >"$tmp/patch-original"
  sudo -n python3 "$harness" run --archive "$bundle" "$cli" update "$candidate" --dry-run
  patch_snapshot >"$tmp/patch-planned"
  cmp "$tmp/patch-original" "$tmp/patch-planned"
fi
if $runtime_probe; then
  legacy_view=$(monitor_hash)
  target_view=$(monitor_expected)
  [[ $legacy_view != "$target_view" ]]
  monitor_check "$legacy_view" 0
  schema_snapshot >"$tmp/full-legacy"
fi
before_db=$(db_identity)
phase='Apply candidate using the published installer'
if $patch; then
  update_candidate
else
  end
  heading 'Migration Upgrade from published v2.3.0'
  migration_upgrade
fi
if $runtime_probe; then
  phase='Reproduce v2.4.1 launcher skipping view-only changes'
  monitor_check "$legacy_view" 0
  schema_snapshot | cmp "$tmp/full-legacy" -
fi
phase='Start the updated deployment and verify its recorded configuration'
vp up
config_state >/dev/null
[[ $(get_public api/ready) == 200 ]]
if [[ $(db_identity) != "$before_db" ]]; then
  echo '::error::Compatible upgrade changed the database container, start time or mounts'
  exit 1
fi
check_application_healthchecks() {
  local mode=$1 service
  for service in public-api admin-api worker billing; do
    docker inspect "$(container "$service")" | jq -e --arg mode "$mode" --arg service "$service" '
      .[0] | .State.Health.Status == "healthy" and
      (.Config.Healthcheck | .Interval == 5000000000 and .Timeout == 4000000000 and .Retries == 15 and
       (if $mode == "probe" then .Test == ["CMD","/usr/local/bin/mzt-probe",$service]
        else .Test[0:3] == ["CMD","node","-e"] end))
    ' >/dev/null
  done
}
if $runtime_probe; then
  monitor_check "$target_view" -1
  rule_version=$(monitor_version)
  vp up
  [[ -n $rule_version && $(monitor_version) == "$rule_version" ]]
  monitor_check "$target_view" -1
  check_application_healthchecks probe
  vp status | tee "$tmp/candidate-status"
  grep -E '^Billing runtime +retained' "$tmp/candidate-status"
  vp doctor
  # Real installed launcher; the optional view cannot prompt in redirected output.
  vp doctor --interactive </dev/null >"$tmp/interactive-doctor"
  grep -F 'no failed checks' "$tmp/interactive-doctor"
  sudo -n sha256sum "$root/state/history.log" >"$tmp/history-before"
  vp history --category release --limit 5 --interactive </dev/null >"$tmp/operations-history"
  grep -F 'historical results, not live status' "$tmp/operations-history"
  grep -F 'update' "$tmp/operations-history"
  sudo -n sha256sum "$root/state/history.log" | cmp "$tmp/history-before" -
fi
if $patch; then
  vp version | grep -F "$candidate"
  [[ $(sudo -n sha256sum "$cli" | cut -d ' ' -f1) == "$(sha256sum "$tmp/candidate/vpnshop.sh" | cut -d ' ' -f1)" ]]
  check_patch_access
  vp config check
  vp config apply --yes | grep -F 'Configuration already applied'
  patch_snapshot >"$tmp/patch-updated"
  cmp "$tmp/patch-original" "$tmp/patch-updated"
fi
if ! $patch; then
  assert_web "$candidate"
  business_snapshot >"$tmp/migrated-business"
  cmp "$tmp/business" "$tmp/migrated-business"
  migrated=$(db_fingerprint)
  vp up | tee "$tmp/repeat-migration"
  grep -F 'Apply migrations · SKIPPED' "$tmp/repeat-migration"
  assert_history "$tmp/target/migration-history.json"
  [[ $(db_fingerprint) == "$migrated" ]]
  deployment_snapshot none >"$tmp/before-rejection"
  expect_error 'Rollback is incompatible with the applied PostgreSQL migration history' vp rollback --yes
  sudo -n test ! -e "$root/state/pending-update"
  [[ $(sudo -n readlink "$root/previous") == "releases/$previous" ]]
  deployment_snapshot none >"$tmp/after-rejection"
  cmp "$tmp/before-rejection" "$tmp/after-rejection"
  assert_web "$candidate"

  # Only the published predecessor lacks External ingress. Exercise its
  # configuration rejection here, before replacing it with a modern bundle.
  sudo -n cp "$root/config/.env" "$tmp/original.env"
  set_setting PUBLIC_INGRESS_MODE external-https
  set_setting PUBLIC_BIND_IP 127.0.0.1
  set_setting PUBLIC_TLS_PORT 18082
  set_setting PUBLIC_TRUSTED_PROXIES 192.0.2.10
  vp config apply --yes
  expect_error 'unsupported or derived variables' vp rollback --yes
  sudo -n cp "$tmp/original.env" "$root/config/.env"
  vp config rollback --yes
  assert_web "$candidate"
  echo "::notice title=Migration Upgrade::Verified $previous → $candidate, encrypted backup, migration history, repeat up and safe refusal"
  end
  heading 'Compatible Rollback with two independent Web digests'
  previous=$candidate
  candidate=v99.0.1
  bundle="$tmp/compatible/vpnshop-deploy-$candidate.tar.gz"
  deployment_snapshot web >"$tmp/unchanged"
  old_web=$(container web)
  # Use the installed candidate's actual launcher in a handset-width PTY
  # for planning and the existing compatible update, preserving the snapshot.
  python3 "$harness" preview-pty sudo -n env -u NO_COLOR -u VPNSHOP_PLAIN TERM=xterm-256color \
    python3 "$harness" run --archive "$bundle" "$cli" update "$candidate" --dry-run | tee "$tmp/update-preview-pty"
  grep -F '2/2 stages complete' "$tmp/update-preview-pty"
  grep -F 'Preview complete; deployment not attempted.' "$tmp/update-preview-pty"
  grep -F 'UPDATE SUMMARY' "$tmp/update-preview-pty"
  grep -F 'RECOMMENDATIONS' "$tmp/update-preview-pty"
  deployment_snapshot web >"$tmp/preview-unchanged"
  cmp "$tmp/unchanged" "$tmp/preview-unchanged"
  # New explicit preview runs exactly the same verified planner via the
  # installed source-free CLI, then exposes the rendered role-specific impact.
  sudo -n python3 "$harness" run --archive "$bundle" "$cli" preview "$candidate" --interactive </dev/null | tee "$tmp/explicit-preview"
  grep -F 'no deployment attempted' "$tmp/explicit-preview"
  grep -F 'image reference changed' "$tmp/explicit-preview"
  grep -F 'not predicted' "$tmp/explicit-preview"
  grep -F 'Current image' "$tmp/explicit-preview"
  deployment_snapshot web >"$tmp/explicit-preview-unchanged"
  cmp "$tmp/unchanged" "$tmp/explicit-preview-unchanged"
  [[ ! -e "$root/state/pending-update" ]]
  update_candidate rich
  assert_web "$candidate"
  [[ $(container web) != "$old_web" ]]
  deployment_snapshot web >"$tmp/updated"
  cmp "$tmp/unchanged" "$tmp/updated"
fi
phase='Roll back against the compatible predecessor database'
if $runtime_probe; then
  # Crash after pointer switch, before the SQL transaction. Recovery must
  # reconcile the selected release before declaring the rollback complete.
  if sudo -n python3 "$harness" run --crash starting "$cli" rollback --yes; then exit 1; fi
  [[ $(sudo -n jq -er .phase "$root/state/pending-update") == starting ]]
  monitor_check "$target_view" -1
  vp recover --yes
  monitor_check "$legacy_view" 0
  schema_snapshot | cmp "$tmp/full-legacy" -
else
  vp rollback --yes
fi
vp version | grep -F "$previous"
[[ $(get_public api/ready) == 200 ]]
check_session
if $runtime_probe; then check_application_healthchecks legacy; fi
if $patch; then
  [[ $(sudo -n sha256sum "$cli" | cut -d ' ' -f1) == "$(cat "$tmp/published-cli")" ]]
  check_patch_access
  vp config check
  vp config apply --yes | grep -F 'Configuration already applied'
  patch_snapshot >"$tmp/patch-rolled-back"
  cmp "$tmp/patch-original" "$tmp/patch-rolled-back"
  vp down
  end
  echo "::notice title=Patch round trip::Verified $previous → $candidate → $previous with External HTTP and unchanged state"
  exit
fi
assert_web "$previous"
deployment_snapshot web >"$tmp/rolled-back"
cmp "$tmp/unchanged" "$tmp/rolled-back"
controls >"$tmp/rollback-controls"
cmp "$tmp/predecessor-controls" "$tmp/rollback-controls"
phase='Reapply the candidate following successful release rollback'
update_candidate
vp up
assert_web "$candidate"
deployment_snapshot web >"$tmp/reapplied"
cmp "$tmp/unchanged" "$tmp/reapplied"
vp rollback --yes
candidate=$previous
bundle="$tmp/candidate/vpnshop-deploy-$candidate.tar.gz"
assert_web "$candidate"
echo "::notice title=Compatible Rollback::Verified Web replacement, rollback, reapply and recovery of the current candidate"
# The published backup predates migrations. Restore only a verified backup of this schema.
vp backup
backup=$(sudo -n ls "$root/backups" | sort | tail -n1)
protected >"$tmp/before"
end

heading "Unapplied drafts, live port conflicts, and config recovery checkpoints"
set_setting PUBLIC_TLS_PORT 18543
vp up | grep -F 'Run vpnshop config apply'
[[ $(get_public api/ready) == 200 ]]
python3 -m http.server 18543 --bind 127.0.0.1 >"$tmp/reserved" 2>&1 &
reserved=$!
curl --retry 5 --retry-connrefused -fsS --max-time 2 http://127.0.0.1:18543/ -o /dev/null
expect_error 'conflicts with an occupied port' vp config apply --yes
kill "$reserved"
wait "$reserved" || true
for phase in config-prepared config-applying config-verified; do
  current=$(config_state)
  if sudo -n python3 "$harness" run --crash "$phase" "$cli" config apply --yes; then
    echo "Configured interruption did not occur at $phase"
    exit 1
  fi
  [[ $(sudo -n jq -er .phase "$root/state/pending-update") == "$phase" ]]
  [[ $(config_state) == "$current" ]]
  expect_error 'An operation is interrupted' vp down
  vp recover --yes
  [[ $(config_state) != "$current" ]]
  sudo -n test ! -e "$root/state/pending-update"
  vp config rollback --yes
  [[ $(config_state) == "$current" ]]
done
current=$(config_state)
if sudo -n python3 "$harness" run --crash config-prepared "$cli" config apply --yes; then
  exit 1
fi
if sudo -n python3 "$harness" run --crash config-reverting "$cli" recover --cancel --yes; then
  exit 1
fi
[[ $(sudo -n jq -er .phase "$root/state/pending-update") == config-reverting ]]
sudo -n mv "$root/secrets/public_cert" "$tmp/missing-recovery.crt"
expect_error 'rollback is still pending' vp recover --yes
[[ $(config_state) == "$current" ]]
sudo -n mv "$tmp/missing-recovery.crt" "$root/secrets/public_cert"
vp recover --yes
[[ $(config_state) == "$current" ]]
sudo -n test ! -e "$root/state/pending-update"
protected >"$tmp/after"
cmp "$tmp/before" "$tmp/after"
end

heading "Restore each listener independently while the other is stopped"
for service in public-edge admin-edge; do
  if [[ $service == public-edge ]]; then other=admin-edge; else other=public-edge; fi
  docker stop "$(container "$other")" "$(container "$service")" >/dev/null
  expect_error "Listener $service was verified, but deployment readiness failed" vp restart "$service"
  grep -F "$service is reachable at its configured bind" "$tmp/failure"
  [[ $(docker inspect --format '{{.State.Status}}' "$(container "$other")") == exited ]]
  vp restart "$other"
done
protected >"$tmp/after"
cmp "$tmp/before" "$tmp/after"
end

heading "Rotate a real leaf and roll back with the approved files"
# The prior rollback retained the manually edited draft port. Use the
# original bind for this separate certificate-only operation.
sudo -n grep -Fx PUBLIC_TLS_PORT=18543 "$root/config/.env"
set_setting PUBLIC_TLS_PORT "$port"
tls_material public renewed
install_tls public renewed
vp config apply --yes
served() { openssl s_client -connect "127.0.0.1:$port" -servername public.mzt.test </dev/null 2>/dev/null |
  openssl x509 -noout -fingerprint -sha256; }
[[ $(served) == "$(fingerprint "$tmp/public-renewed.crt")" ]]
expect_error 'approved' vp config rollback --yes
install_tls public old
vp config rollback --yes
[[ $(served) == "$(fingerprint "$tmp/public-old.crt")" ]]
end

heading "Mixed Direct and External: localhost HTTP, private HTTP, and upstream HTTPS"
set_setting PUBLIC_INGRESS_MODE external-http
set_setting PUBLIC_HTTP_PORT 18080
# Discover the Docker peer in an explicit reject-only first configuration.
set_setting PUBLIC_TRUSTED_PROXIES 192.0.2.10
vp config apply --yes
sudo -n mv "$root/secrets/public_cert" "$tmp/public-unused.crt"
sudo -n mv "$root/secrets/public_key" "$tmp/public-unused.key"
sudo -n mv "$root/secrets/monitor_public_cert" "$tmp/public-unused-monitor.crt"
vp up
[[ $(requests -H "Host: public.mzt.test:$port" http://127.0.0.1:18080/) == 403 ]]
peer=$(docker logs "$(container public-edge)" 2>&1 | jq -Rr 'fromjson? | select(.event=="untrusted-ingress-peer") | .peer' | tail -1)
[[ -n $peer ]]
set_setting PUBLIC_TRUSTED_PROXIES "$peer"
# A host probe can now arrive from the trusted peer, but it carries no proxy
# proof. Restrict accepted external metadata to what the reverse proxy sets.
vp config apply --yes
[[ $(requests -H "Host: public.mzt.test:$port" http://127.0.0.1:18080/) == 403 ]]

start_proxy http://127.0.0.1:18080 ''
check_session
[[ $(get_public api/auth/logout -X POST -H 'Origin: https://wrong.invalid' -b "$tmp/customer.cookies") == 403 ]]
stop_proxy
vp up | grep -F 'Deployment is ready.'
[[ $(get_public api/ready 2>/dev/null || :) == 000 ]]
sudo -n ip address add 10.23.87.5/32 dev lo
set_setting PUBLIC_BIND_IP 10.23.87.5
set_setting PUBLIC_TRUSTED_PROXIES "$peer,10.23.87.5"
vp config apply --yes
start_proxy http://10.23.87.5:18080 ''
stop_proxy
sudo -n ip address del 10.23.87.5/32 dev lo
expect_error 'is absent' vp restart public-edge
sudo -n ip address add 10.23.87.5/32 dev lo
vp restart public-edge
vp config rollback --yes
install_tls public old
set_setting PUBLIC_INGRESS_MODE external-https
set_setting PUBLIC_BIND_IP 127.0.0.1
set_setting PUBLIC_TLS_PORT 18082
set_setting PUBLIC_TRUSTED_PROXIES "$peer"
vp config apply --yes
start_proxy https://127.0.0.1:18082 'proxy_ssl_server_name on; proxy_ssl_name public.mzt.test; proxy_ssl_verify on; proxy_ssl_trusted_certificate /fixture/public-old.crt;'
check_session
stop_proxy
# The published predecessor rejection is checked during Migration Upgrade.
set_setting PUBLIC_INGRESS_MODE direct
set_setting PUBLIC_TLS_PORT "$port"
vp config apply --yes
[[ $(get_public api/ready) == 200 ]]
protected >"$tmp/after"
cmp "$tmp/before" "$tmp/after"
end

heading "Safely stop despite unusable settings, then start the same project"
revision=$(config_state)
applied="$root/state/config-revisions/$revision/operator.env"
sudo -n mv "$applied" "$tmp/approved.env"
sudo -n mv "$root/secrets/public_cert" "$tmp/approved.crt"
for command in status doctor; do
  expect_error 'Configuration            ERROR' vp "$command"
  grep -F 'PostgreSQL server        accepting connections' "$tmp/failure"
  grep -E 'Container (public-edge|admin-edge) +running' "$tmp/failure"
done
vp down
[[ -z $(docker ps -q --filter label=com.docker.compose.project=vpnshop-single) ]]
sudo -n mv "$tmp/approved.env" "$applied"
sudo -n mv "$tmp/approved.crt" "$root/secrets/public_cert"
vp up
[[ $(get_public api/ready) == 200 ]]
[[ $(container db) == "$(awk 'NR==1 { print $1 }' "$tmp/before" | cut -c1-12)" ]]
controls >"$tmp/restarted-controls"
cmp "$tmp/predecessor-controls" "$tmp/restarted-controls"
end

heading "Restore the real encrypted backup and verify data before reactivation"
[[ -n $backup ]]
python3 "$harness" confirm 'Type the backup ID to confirm' "$backup" sudo -n "$cli" restore "$backup"
[[ $(sudo -n jq -er .phase "$root/state/pending-update") == awaiting-reconciliation ]]
expect_error 'Restore is awaiting reconciliation' vp down
# The historical session must be revoked on restore; the financial records must survive.
sql <"$fixtures/../backup/control-totals.sql" >"$tmp/restored-controls"
monitor_check "$(monitor_expected)" -1
head -n1 "$tmp/predecessor-controls" >"$tmp/expected-restored-controls"
cmp "$tmp/expected-restored-controls" "$tmp/restored-controls"
[[ $(sql -c "SELECT count(*) FROM \"SessionFamily\" WHERE \"userId\"='df5-user' AND \"revokedAt\" IS NULL") == 0 ]]
restore_id=$(sudo -n jq -er .scratch "$root/state/pending-update")
python3 "$harness" confirm 'Type the restore ID' "$restore_id" sudo -n "$cli" restore-finish "$restore_id"
sudo -n test ! -e "$root/state/pending-update"
[[ $(get_public api/ready) == 200 ]]
[[ $(get_public api/me/subscription -b "$tmp/customer.cookies") == 401 ]]
end

# Remove only this disposable project to exercise clean install on the same VM.
vp down
docker ps -aq --filter label=com.docker.compose.project=vpnshop-single | xargs -r docker rm >/dev/null
docker network ls -q --filter label=com.docker.compose.project=vpnshop-single | xargs -r docker network rm >/dev/null
docker volume ls -q --filter label=com.docker.compose.project=vpnshop-single | xargs -r docker volume rm >/dev/null
sudo -n mv "$root" "$tmp/previous-install"
sudo -n rm "$cli"

heading "Clean Edge preparation with a handset-width terminal"
# Disposable CI runner, no Edge services are started. Preserve existing
# Single install --configure acceptance separately.
[[ -z $(docker ps -aq --filter label=com.docker.compose.project=vpnshop-edge) ]]
python3 "$harness" preview-pty sudo -n env -u NO_COLOR -u VPNSHOP_PLAIN TERM=xterm-256color \
  python3 "$harness" run --archive "$bundle" "$tmp/candidate/vpnshop.sh" install "$candidate" --role edge | tee "$tmp/install-rich-pty"
grep -F 'MZT CONTROL / INSTALL' "$tmp/install-rich-pty"
grep -F '4/4 stages complete' "$tmp/install-rich-pty"
grep -F 'Installation prepared' "$tmp/install-rich-pty"
grep -F 'INSTALL SUMMARY' "$tmp/install-rich-pty"
grep -F 'not verified; services not started' "$tmp/install-rich-pty"
grep -F 'RECOMMENDATIONS' "$tmp/install-rich-pty"
sudo -n grep -Fx edge "$root/state/role"
[[ $(sudo -n readlink "$root/current") == "releases/$candidate" ]]
[[ $(sudo -n sha256sum "$cli" | cut -d ' ' -f1) == "$(sha256sum "$tmp/candidate/vpnshop.sh" | cut -d ' ' -f1)" ]]
[[ -z $(docker ps -aq --filter label=com.docker.compose.project=vpnshop-edge) ]]
sudo -n mv "$root" "$tmp/rich-edge-install"
sudo -n rm "$cli"
end

heading "Clean candidate install and initial configure with a real terminal"
sudo -n setfacl -m d:u::rwx,d:g::rwx,d:o::rwx /opt
python3 "$harness" configure initial sudo -n python3 "$harness" run --archive "$bundle" \
  "$tmp/candidate/vpnshop.sh" install "$candidate" --role single --configure
[[ $(sudo -n stat -c %a "$root/releases/$candidate") == 700 ]]
sudo -n setfacl -k /opt
sudo -n grep -Fx RESOURCE_PROFILE=micro "$root/config/resources.env"
origins
set_setting MZT_ENABLE_LOCAL_BACKUP 0
set_setting PUBLIC_INGRESS_MODE external-http
set_setting ADMIN_INGRESS_MODE external-http
set_setting PUBLIC_HTTP_PORT 18080
set_setting ADMIN_HTTP_PORT 18081
set_setting PUBLIC_TRUSTED_PROXIES 192.0.2.10
set_setting ADMIN_TRUSTED_PROXIES 192.0.2.11
vp config check | tee "$tmp/initial-check"
grep -F 'Initial service creation' "$tmp/initial-check"
if grep -E 'maintenance window|briefly be unavailable' "$tmp/initial-check"; then
  echo '::error::Fresh configuration incorrectly warned about live downtime'
  exit 1
fi

# Remove only the fixture's edge digest. The real installed CLI must fetch it
# again from the isolated immutable registry when starting the clean stack.
edge_ref=$(tar -xOf "$bundle" release.env | sed -n 's/^EDGE_IMAGE=//p')
[[ $edge_ref == ghcr.io/skrskr7799-design/vpnshop/edge@sha256:* ]]
docker image rm "$edge_ref"
if docker image inspect "$edge_ref" >/dev/null 2>&1; then
  echo '::error::Edge image digest was still available before the cold start'
  exit 1
fi
vp up | tee "$tmp/cold-up"
monitor_check "$(monitor_expected)" -1
grep -F 'Pull image 1/1 ·' "$tmp/cold-up"
grep -F 'Check required secret files · OK' "$tmp/cold-up"
grep -F 'Verify secret ownership · OK' "$tmp/cold-up"
grep -F 'Start PostgreSQL and wait for readiness · OK' "$tmp/cold-up"
grep -F 'Initialize database and verify migrations · OK' "$tmp/cold-up"
grep -F 'Start and reconcile services · OK' "$tmp/cold-up"
grep -F 'Check service readiness and ingress · OK' "$tmp/cold-up"
grep -F 'Record successfully applied configuration · OK' "$tmp/cold-up"

snapshot() {
  docker ps --no-trunc --filter label=com.docker.compose.project=vpnshop-single \
    --filter label=com.docker.compose.oneoff=False --format '{{.ID}}' |
    sort | xargs -r docker inspect |
    jq -c '[.[] | {Id, started: .State.StartedAt, mounts: (.Mounts | sort_by(.Destination))}]'
  config_state
  db_fingerprint
}
snapshot >"$tmp/clean-snapshot"
vp up | tee "$tmp/repeat-up"
grep -F 'Pull images · SKIPPED' "$tmp/repeat-up"
grep -F 'Apply migrations · SKIPPED' "$tmp/repeat-up"
grep -F 'Record applied configuration · SKIPPED' "$tmp/repeat-up"
snapshot >"$tmp/after-repeat"
cmp "$tmp/clean-snapshot" "$tmp/after-repeat"

# Exercise read-only diagnostics against actual attachments, then deliberately
# create drift in this disposable project and verify that doctor reports it.
EXPECTED_FAILURE=1 vp doctor >"$tmp/doctor" || true
grep -E '^Billing runtime +disabled' "$tmp/doctor"
[[ -z $(container billing) ]]
grep -E '^Docker attachments +OK: checked ([0-9]+)/\1 active services' "$tmp/doctor"
docker network create mzt-crf-attachment >/dev/null
docker network connect mzt-crf-attachment "$(container web)"
expect_error 'web network attachments differ from Compose' vp doctor
docker network disconnect mzt-crf-attachment "$(container web)"
docker network rm mzt-crf-attachment >/dev/null
snapshot >"$tmp/after-doctor"
cmp "$tmp/clean-snapshot" "$tmp/after-doctor"

sudo -n mv "$root/secrets/web_jwt" "$tmp/hold-secret"
expect_error 'Check required secret files · FAILED' vp up
cp "$tmp/failure" "$tmp/failed-up"
if grep -F 'Deployment is ready.' "$tmp/failed-up"; then
  echo '::error::Failed startup reported readiness'
  exit 1
fi
sudo -n mv "$tmp/hold-secret" "$root/secrets/web_jwt"
sudo -n python3 - "$root/secrets" "$tmp"/{cold-up,repeat-up,failed-up,doctor} <<'PY_CHECK'
from pathlib import Path
import sys
secrets = Path(sys.argv[1])
for log in map(Path, sys.argv[2:]):
    for name in ("web_jwt", "web_cookie", "admin_key", "public_url"):
        if (secrets / name).read_bytes().strip() in log.read_bytes():
            raise SystemExit("A test secret appeared in CLI output")
PY_CHECK
echo 'CRF: clean startup, cold pull, idempotent startup, network drift, failure feedback and redaction verified.'

[[ $(requests -H "Host: public.mzt.test:$port" http://127.0.0.1:18080/) == 403 ]]
[[ $(requests -H "Host: admin.mzt.test:$admin_port" http://127.0.0.1:18081/) == 403 ]]
sudo -n test ! -e "$root/secrets/public_cert"
sudo -n test ! -e "$root/secrets/admin_cert"
config_state >/dev/null
end

heading "Micro to Small to Micro: preserve data, database identity and unaffected workloads"
# Populate the new database before changing resources. Reuse the commercial fixture
# without registration: the optional AuthIdentity INSERT selects no rows.
sql <"$fixtures/v2_bundle_acceptance.sql"
# The fixture now has a financial footprint. Accept the resulting activation
# before recording unaffected workload identities for the resource-profile switch.
vp up
[[ -n $(container billing) ]]
controls >"$tmp/profile-controls"
jq -e '.users == 1 and .orders == 1 and .payments == 1 and .ledger == 1 and .allocations == 1
       and .grants == 1 and .jobs == 1' < <(head -n1 "$tmp/profile-controls") >/dev/null
profile_database() {
  docker inspect --format '{{range .Mounts}}{{if eq .Destination "/state/db"}}{{.Type}}|{{.Name}}|{{.Source}}{{end}}{{end}}' "$(container db)"
  sql -c "SELECT system_identifier FROM pg_control_system()"
  sql -c "SELECT oid FROM pg_database WHERE datname='vpnshop'"
  db_fingerprint
}
profile_unaffected() {
  docker ps --no-trunc --filter label=com.docker.compose.project=vpnshop-single \
    --filter label=com.docker.compose.oneoff=False --format '{{.Label "com.docker.compose.service"}} {{.ID}}' |
    sort | while read -r service identity; do
      [[ $service != db ]] || continue
      printf '%s ' "$service"
      docker inspect --format '{{.Id}} {{.State.StartedAt}}' "$identity"
    done
}
profile_rows() {
  sql <<'SQL'
SELECT id || '|' || md5(to_jsonb(t)::text) FROM "PaymentTransaction" t WHERE id='df5-capture';
SELECT id || '|' || md5(to_jsonb(t)::text) FROM "OrderAllocation" t WHERE id='df5-allocation';
SELECT id || '|' || md5(to_jsonb(t)::text) FROM "PeriodGrant" t WHERE id='df5-period';
SQL
}
assert_profile() {
  local name=$1 memory=$2 buffers=$3 work_mem=$4
  [[ $(sudo -n grep -h '^RESOURCE_PROFILE=' "$root/state/config-revisions/$(config_state)/resources.env") == "RESOURCE_PROFILE=$name" ]]
  [[ $(docker inspect --format '{{.HostConfig.NanoCpus}} {{.HostConfig.Memory}}' "$(container db)") == "1000000000 $((memory * 1024 * 1024))" ]]
  [[ $(sql -c "SELECT pg_size_bytes(current_setting('shared_buffers')) || '|' || pg_size_bytes(current_setting('work_mem'))") == "$((buffers * 1024 * 1024))|$((work_mem * 1024 * 1024))" ]]
  echo "$name: verified 1 CPU, $memory MiB RAM, $buffers MiB shared_buffers, $work_mem MiB work_mem"
}
assert_profile_invariants() {
  profile_database >"$tmp/profile-db-current"
  cmp "$tmp/profile-db" "$tmp/profile-db-current"
  profile_unaffected >"$tmp/profile-services-current"
  cmp "$tmp/profile-services" "$tmp/profile-services-current"
  controls >"$tmp/profile-controls-current"
  cmp "$tmp/profile-controls" "$tmp/profile-controls-current"
  profile_rows >"$tmp/profile-rows-current"
  cmp "$tmp/profile-rows" "$tmp/profile-rows-current"
}
assert_profile micro 512 64 2
profile_database >"$tmp/profile-db"
grep -Eq '^volume\|[^|]+\|.+$' "$tmp/profile-db"
profile_unaffected >"$tmp/profile-services"
grep -q '^public-api ' "$tmp/profile-services"
grep -q '^admin-api ' "$tmp/profile-services"
grep -q '^worker ' "$tmp/profile-services"
profile_rows >"$tmp/profile-rows"
[[ $(wc -l <"$tmp/profile-rows") == 3 ]]
micro_db=$(container db)
python3 "$harness" configure existing sudo -n "$cli" configure | tee "$tmp/live-profile-change"
grep -F 'Plan a maintenance window: database work may pause.' "$tmp/live-profile-change"
assert_profile small 1024 128 4
assert_profile_invariants
small_db=$(container db)
[[ -n $small_db && $small_db != "$micro_db" ]]
vp up
assert_profile_invariants
[[ $(container db) == "$small_db" ]]
vp config rollback --yes
assert_profile micro 512 64 2
assert_profile_invariants
[[ -n $(container db) && $(container db) != "$small_db" ]]
end

heading "OAuth provider credential onboarding, rollback and interrupted rotation"
provider_file() {
  sudo -n install -m 0400 -o 1000 -g 1000 "$2" "$root/secrets/.$1.next"
  sudo -n mv "$root/secrets/.$1.next" "$root/secrets/$1"
}
providers() {
  docker exec "$(container public-api)" node -e '
    fetch("http://127.0.0.1:3000/api/auth/oauth/providers").then(async r => {
      if (!r.ok) process.exit(1);
      console.log(JSON.stringify((await r.json()).providers));
    }).catch(() => process.exit(1));'
}
for provider in google telegram; do
  openssl rand -hex 32 >"$tmp/$provider-original"
  provider_file "${provider}_client_secret" "$tmp/$provider-original"
done
set_setting GOOGLE_CLIENT_ID 'fixture.apps.googleusercontent.com'
set_setting TELEGRAM_CLIENT_ID '123456789'
set_setting TELEGRAM_OIDC_VERIFIED true
set_setting GOOGLE_AUTH_ENABLED true
set_setting TELEGRAM_AUTH_ENABLED true
set_setting MZT_ENABLE_OAUTH_EGRESS 1
vp config check
vp up
providers | jq -e '.google == false and .telegram == false' >/dev/null
vp config apply --yes
providers | jq -e '.google and .telegram' >/dev/null
vp config apply --yes | grep -F 'Configuration already applied'
vp config rollback --yes
providers | jq -e '.google == false and .telegram == false' >/dev/null
vp config apply --yes
openssl rand -hex 32 >"$tmp/google-rotated"
provider_file google_client_secret "$tmp/google-rotated"
if sudo -n python3 "$harness" run --crash config-prepared "$cli" config apply --yes; then
  echo '::error::Credential rotation did not stop at config-prepared'
  exit 1
fi
[[ $(sudo -n jq -r .phase "$root/state/pending-update") == config-prepared ]]
vp recover --yes
expect_error 'Mounted secret files differ from the approved configuration' vp config rollback --yes
provider_file google_client_secret "$tmp/google-original"
vp config rollback --yes
providers | jq -e '.google and .telegram' >/dev/null
set_setting GOOGLE_AUTH_ENABLED false
set_setting TELEGRAM_AUTH_ENABLED false
set_setting MZT_ENABLE_OAUTH_EGRESS 0
vp config apply --yes
providers | jq -e '.google == false and .telegram == false' >/dev/null
worker_before_drain=$(container worker)
[[ $worker_before_drain =~ ^[0-9a-f]{12,64}$ ]]
vp down
[[ $(docker inspect --format '{{.State.Status}} {{.State.ExitCode}} {{.State.OOMKilled}}' "$worker_before_drain") == "exited 0 false" ]]
end
# Exercise the real, source-free cleanup command on synthetic old objects,
# only after the rest of this disposable runner's deployment tests are done.
if ! $patch && ! $runtime_probe; then
  heading "CLI storage maintenance: preview, scoped removal and protection"
  docker ps -aq --no-trunc --filter label=com.docker.compose.project=vpnshop-single | sort >"$tmp/storage-project-before"
  docker volume ls -q | sort >"$tmp/storage-volumes-before"
  current_web=$(sudo -n sed -n 's/^WEB_IMAGE=//p' "$root/current/release.env")
  current_web_id=$(docker image inspect --format '{{.Id}}' "$current_web")
  # Create a unique image in the isolated local registry, never push to GHCR.
  seed=$(docker create --network none --entrypoint /bin/true "$current_web")
  fixture_target=localhost:443/skrskr7799-design/vpnshop/web:cli06-acceptance
  docker commit --change "LABEL mzt.storage.acceptance=$GITHUB_RUN_ID" "$seed" "$fixture_target" >/dev/null
  docker rm "$seed" >/dev/null
  digest=$(docker push "$fixture_target" | sed -nE 's/.*digest: (sha256:[a-f0-9]{64}).*/\1/p')
  [[ $digest =~ ^sha256:[a-f0-9]{64}$ ]]
  fixture_ref="ghcr.io/skrskr7799-design/vpnshop/web@$digest"
  docker pull "$fixture_ref" >/dev/null
  docker image rm "$fixture_target" >/dev/null
  loopback_ref="localhost:443/skrskr7799-design/vpnshop/web@$digest"
  if docker image inspect "$loopback_ref" >/dev/null 2>&1; then
    docker image rm "$loopback_ref" >/dev/null
  fi
  fixture_id=$(docker image inspect --format '{{.Id}}' "$fixture_ref")
  [[ $fixture_id != "$current_web_id" && $fixture_id =~ ^sha256:[a-f0-9]{64}$ ]]
  own_id=$(docker create --read-only --network none --entrypoint /bin/true \
    --label com.docker.compose.project=vpnshop-single --label com.docker.compose.project.working_dir="$root" \
    --label com.docker.compose.service=web --label com.docker.compose.oneoff=False "$fixture_ref")
  docker start -a "$own_id"
  foreign_id=$(docker create --read-only --network none --entrypoint /bin/true \
    --label com.docker.compose.project=foreign "$fixture_ref")
  vp cleanup --containers-only --container-id "$own_id" | tee "$tmp/storage-preview"
  grep -F "$own_id" "$tmp/storage-preview"
  grep -F 'Preview only; no objects deleted' "$tmp/storage-preview"
  docker container inspect "$own_id" "$foreign_id" >/dev/null
  python3 "$harness" confirm "Type cleanup to remove" cleanup sudo -n "$cli" \
    cleanup --containers-only --container-id "$own_id" --apply
  if docker container inspect "$own_id" >/dev/null 2>&1; then echo "::error::Old fixture container retained"; exit 1; fi
  docker container inspect "$foreign_id" >/dev/null
  vp cleanup --images-only --image-id "$fixture_id" --apply | grep -F 'No eligible objects; nothing deleted'
  docker image inspect "$fixture_ref" >/dev/null
  docker rm "$foreign_id" >/dev/null
  # A non-VPNShop tag is a positive ownership conflict, even on the same ID.
  docker image tag "$fixture_ref" cli06-foreign:hold
  vp cleanup --images-only --image-id "$fixture_id" --apply | grep -F 'No eligible objects; nothing deleted'
  docker image rm cli06-foreign:hold >/dev/null
  vp cleanup --images-only --image-id "$current_web_id" --apply | grep -F 'No eligible objects; nothing deleted'
  vp cleanup --images-only --image-id "$fixture_id" | grep -F "$fixture_id"
  # Real 74-column handset-like PTY: compact preview, details and exact-ID
  # inventory must agree without mutating any Docker object.
  python3 "$harness" preview-pty sudo -n env -u NO_COLOR -u VPNSHOP_PLAIN TERM=xterm-256color "$cli" \
    cleanup --images-only --image-id "$fixture_id" | tee "$tmp/storage-compact-pty"
  grep -F 'ELIGIBLE UNUSED IMAGES' "$tmp/storage-compact-pty"
  grep -F 'Size (MiB)' "$tmp/storage-compact-pty"
  grep -F "${fixture_id:7:12}" "$tmp/storage-compact-pty"
  grep -F 'Preview only; no objects deleted' "$tmp/storage-compact-pty"
  python3 "$harness" preview-pty sudo -n env -u NO_COLOR -u VPNSHOP_PLAIN TERM=xterm-256color "$cli" \
    cleanup --images-only --image-id "$fixture_id" --details | tee "$tmp/storage-details-pty"
  python3 - "$tmp/storage-compact-pty" "$tmp/storage-details-pty" "$fixture_id" <<'PYTHON'
import re, sys
from pathlib import Path
compact, details = (re.sub(r"\s+", "", re.sub(r"\x1b\[[0-9;]*m", "", Path(p).read_text())) for p in sys.argv[1:3])
assert sys.argv[3] not in compact and sys.argv[3] in details
PYTHON
  docker image inspect "$fixture_ref" >/dev/null
  python3 "$harness" confirm "Type cleanup to remove" cleanup sudo -n "$cli" \
    cleanup --images-only --image-id "$fixture_id" --apply
  if docker image inspect "$fixture_id" >/dev/null 2>&1; then echo "::error::Old fixture image retained"; exit 1; fi
  docker image inspect "$current_web_id" >/dev/null
  docker ps -aq --no-trunc --filter label=com.docker.compose.project=vpnshop-single | sort >"$tmp/storage-project-after"
  docker volume ls -q | sort >"$tmp/storage-volumes-after"
  cmp "$tmp/storage-project-before" "$tmp/storage-project-after"
  cmp "$tmp/storage-volumes-before" "$tmp/storage-volumes-after"
  end
fi
echo "Standalone install, upgrade, lifecycle, recovery and Direct/External listeners verified."
