#!/usr/bin/env bash
# A fresh disposable VM only. The published launcher controls this test project.
set -Eeuo pipefail
[[ ${GITHUB_ACTIONS:-} == true && ${RUNNER_ENVIRONMENT:-} == github-hosted ]]
trap 'echo "::error title=Research deployment::Failure at deployment.sh line $LINENO"' ERR
root=/opt/vpnshop
[[ ! -e $root && ! -e /usr/local/bin/vpnshop ]]
[[ -z $(docker ps -aq --filter label=com.docker.compose.project=vpnshop-single) ]]
assets=$RUNNER_TEMP/research-release
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
umask 077
for directory in /opt /usr/local/bin; do
  [[ -d $directory && ! -L $directory ]]
  sudo -n chown root:root "$directory"
  sudo -n chmod go-w "$directory"
done
sudo -n setfacl -k /opt
if ! sudo -n --preserve-env=GH_TOKEN bash "$assets/vpnshop.sh" install v2.4.1 --role single --attest >"$tmp/install" 2>&1; then
  cat "$tmp/install"
  sed -nE 's/^MZT \/ VPNSHOP · (ERROR|PREFLIGHT) · /::error title=Research installer::/p' "$tmp/install"
  exit 1
fi
cat "$tmp/install"
setting() {
  sudo -n sed -i "/^$1=/d" "$root/config/.env"
  printf '%s=%s\n' "$1" "$2" | sudo -n tee -a "$root/config/.env" >/dev/null
}
setting MZT_DEPLOY_ENV staging
setting PUBLIC_HOST public.mzt.test
setting PUBLIC_ORIGIN https://public.mzt.test:18443
setting PUBLIC_TLS_PORT 18443
setting ADMIN_HOSTNAME admin.mzt.test
setting ADMIN_ORIGIN https://admin.mzt.test:18444
setting ADMIN_TLS_PORT 18444
setting ADMIN_BIND_IP 127.0.0.1
setting ADMIN_ACCESS_MODE local
setting ADMIN_CLIENT_CIDRS 127.0.0.1/32,172.30.74.1/32
for scope in public admin; do
  key=${scope}_key
  if [[ $scope == admin ]]; then key=admin_tls_key; fi
  openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj "/CN=$scope.mzt.test" \
    -addext "subjectAltName=DNS:$scope.mzt.test" -keyout "$tmp/key" -out "$tmp/crt" 2>/dev/null
  sudo -n install -m 0400 -o 101 -g 101 "$tmp/key" "$root/secrets/$key"
  sudo -n install -m 0400 -o 101 -g 101 "$tmp/crt" "$root/secrets/${scope}_cert"
  sudo -n install -m 0400 -o 1000 -g 1000 "$tmp/crt" "$root/secrets/monitor_${scope}_cert"
done
openssl rand -base64 32 >"$tmp/logical-key"
sudo -n install -m 0400 -o 999 -g 999 "$tmp/logical-key" "$root/secrets/logical_key"
if ! sudo -n vpnshop up >"$tmp/cli-up" 2>&1; then
  cat "$tmp/cli-up"
  sed -nE 's@^MZT / VPNSHOP · (ERROR|PREFLIGHT) · @::error title=Research startup::@p' "$tmp/cli-up"
  exit 1
fi
cat "$tmp/cli-up"
sudo -n --preserve-env=APPLICATION python3 ops/research/healthcheck/run.py actual "$RUNNER_TEMP/healthcheck-results"
sudo -n vpnshop down
