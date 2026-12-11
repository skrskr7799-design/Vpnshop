#!/usr/bin/env bash
set -Eeuo pipefail
[[ ${GITHUB_ACTIONS:-} == true && ${RUNNER_ENVIRONMENT:-} == github-hosted ]]
cd "$(dirname "$0")"
assets=$RUNNER_TEMP/research-release
results=$RUNNER_TEMP/healthcheck-results
mkdir -p "$assets" "$results"
gh release download v2.4.1 -R skrskr7799-design/Vpnshop -D "$assets" -p 'vpnshop*'
(
  cd "$assets"
  sha256sum -c ./*.sha256
  for artifact in vpnshop.sh vpnshop-deploy-v2.4.1.tar.gz; do
    gh attestation verify "$artifact" -R skrskr7799-design/Vpnshop \
      --signer-workflow skrskr7799-design/Vpnshop/.github/workflows/release-images.yml \
      --source-ref refs/heads/main --deny-self-hosted-runners
  done
)
release=$assets/vpnshop-deploy-v2.4.1.tar.gz
application=$(tar -xOf "$release" release-images.json | jq -er '.images.application.reference')
source_sha=$(tar -xOf "$release" release.env | sed -n 's/^GIT_SHA=//p')
[[ $source_sha == b20a184bf932003954b3fecfa6f76340f978a7a4 ]]
echo "APPLICATION=$application" >>"$GITHUB_ENV"
printf '%s\n' "$application" >"$results/published-image.txt"
export GOTOOLCHAIN=go1.26.2 CGO_ENABLED=0
go version
for name in probe fixture; do
  go build -trimpath -buildvcs=false -ldflags='-s -w -buildid=' -o "$name" "$name.go"
done
file probe | grep 'statically linked'
{
  uname -srmo
  lscpu
  docker version
  docker compose version
  go version
  sha256sum probe fixture
  stat -c '%n %s bytes' probe fixture
} >"$results/runner.txt"
docker pull "$application"
docker build --build-arg "APPLICATION=$application" -f Dockerfile.curl -t mzt-research:curl .
docker build --build-arg "APPLICATION=$application" -f Dockerfile.go -t mzt-research:go .
for entry in "base:$application" "curl:mzt-research:curl" "go:mzt-research:go"; do
  name=${entry%%:*}
  image=${entry#*:}
  docker image inspect --format '{{json .Size}}' "$image" >"$results/$name.bytes"
  docker run --rm --network none --entrypoint dpkg-query "$image" \
    -W '-f=${Package}\t${Version}\n' | sort >"$results/$name.packages.tsv"
done
diff -u "$results/base.packages.tsv" "$results/curl.packages.tsv" >"$results/curl.package-diff" || [[ $? == 1 ]]
cmp "$results/base.packages.tsv" "$results/go.packages.tsv"
docker run --rm --network none --entrypoint sh "$application" -c '! command -v curl'
