#!/bin/bash
set -Eeuo pipefail
[[ $RUNNER_ENVIRONMENT == github-hosted ]]
revision=76505811b76a95d4016b7ae4a35e6298ba312fdf
if [[ $VARIANT == baseline ]]; then revision=b20a184bf932003954b3fecfa6f76340f978a7a4; fi
git worktree add --detach "$RUNNER_TEMP/source" "$revision"
cd "$RUNNER_TEMP/source"
mkdir "$RUNNER_TEMP/evidence"
echo "$revision" > "$RUNNER_TEMP/evidence/source"
sudo apt-get update -qq
sudo apt-get install -y python3-psycopg
if [[ $VARIANT == baseline ]]; then
  gh release download v2.4.1 -R skrskr7799-design/Vpnshop -p vpnshop-deploy-v2.4.1.tar.gz -D "$RUNNER_TEMP"
  file="$RUNNER_TEMP/vpnshop-deploy-v2.4.1.tar.gz"
  echo "6131f0945163a4dc1f25dd0087eba993ba0fafb1f6426a3dcf13d89e24c02aa5  $file" | sha256sum -c -
  tar -xOf "$file" release.env | grep -Fx "GIT_SHA=$revision"
  tar -xOf "$file" release-images.json | jq -r '.images | to_entries[] | [.key,.value.reference]|@tsv' |
    while read -r image ref; do
      docker pull "$ref"
      docker tag "$ref" "mzt-ci-$image:$revision"
    done
else
  python3 ops/scripts/v2_release.py build-candidate
fi
if [[ $LANE == trial || $LANE == mocks ]]; then
  # Only the separate test driver contains the mock adapters.
  cp "$LAB/mocks.ts" apps/api/src/test/rte08.ts
  cat Dockerfile "$LAB/driver.Dockerfile" | docker build -f - --target driver -t rte08-driver .
fi
