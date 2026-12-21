# Sourced by run.sh. Templates are created only in its disposable database.
sql <<<"CREATE TABLE rm01_disposable (id int)"
cases=(10:1)
if [[ $profile == full ]]; then
  cases=(10:1 100:1 500:1 timeout:1 10:10 10:100 10:1000)
fi
tags=(candidate)
if [[ $profile == full ]]; then tags=(base reviewed candidate); fi
for tag in "${tags[@]}"; do
  mkdir "$out/$tag"
  case "$tag" in
    base) ref=0e0ce318df270def50885047888a9c466c83f136 ;;
    reviewed) ref=76e558a1c47950e76ad095b6c7da92732e7017a9 ;;
    candidate) ref=HEAD ;;
  esac
  git -C "$root" archive "$ref:apps/api" src package.json | tar -x -C "$out/$tag"
  ln -s "$PWD/node_modules" "$out/$tag/node_modules"
  if [[ $tag == candidate ]]; then cp -r src/. "$out/$tag/src/"; fi
  cp "$here/integrated.fixture" "$out/$tag/src/test/runtime.test.ts"
  echo 'export { durableCooldown } from "../modules/remnawave/panel-cooldown";' >"$out/$tag/src/test/lab-cooldown.ts"
  if [[ $tag != candidate ]]; then echo "export const durableCooldown = undefined;" >"$out/$tag/src/test/lab-cooldown.ts"; fi
done
for sample in "${cases[@]}"; do
  if [[ -n ${ONLY:-} && $sample != "$ONLY" ]]; then continue; fi
  for round in 1 2 3; do
    for tag in "${tags[@]}"; do
      if [[ -n ${BUILD:-} && $tag != "$BUILD" ]]; then continue; fi
      if [[ $tag == base && $sample != 10:1 && $sample != 100:1 && $sample != 500:1 ]]; then continue; fi
      if [[ $tag != candidate && $sample == timeout:1 ]]; then continue; fi
      name="lab_${tag}_${round}_${sample/:/_}"
      docker exec "$id" createdb -U postgres -T postgres "$name"
      (cd "$out/$tag"
        "${lab[@]}" DATABASE_URL="${DATABASE_URL%/*}/$name" ADMIN_ENABLED=true ADMIN_ENCRYPTION_KEY="$(openssl rand -base64 32)" \
         WEB_ORIGIN=http://localhost:5173 SAMPLE="$sample" TAG="$tag" REMNAWAVE_ENABLED=true REMNAWAVE_REVISION_MODE=staging \
         REMNAWAVE_STAGING_ORIGIN=https://panel.example.invalid REMNAWAVE_STAGING_LINK_ORIGIN=https://links.example.invalid \
         REMNAWAVE_STAGING_INSTANCE=staging-test REMNAWAVE_STAGING_TOKEN=synthetic REMNAWAVE_STAGING_SQUADS=11111111-1111-4111-8111-111111111111 \
         node node_modules/vitest/vitest.mjs run src/test/runtime.test.ts >"$out/$name.log" 2>&1)
      sed -n 's/^.*RM02 {/{/p' "$out/$name.log" | tee -a "$out/runs.jsonl"
      docker exec "$id" dropdb -U postgres "$name"
    done
    if [[ $profile == quick ]]; then break; fi
  done
done
