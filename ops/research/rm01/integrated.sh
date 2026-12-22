# Sourced by run.sh. Templates are created only in its disposable database.
sql <<<"CREATE TABLE rm01_disposable (id int)"
cases=(10:1)
if [[ $profile == full ]]; then
  cases=(10:1 100:1 500:1 timeout:1 10:10 10:100 10:1000)
fi
tags=(candidate)
if [[ $profile == full ]]; then tags=(base reviewed candidate); fi
variants=(standard)
if [[ $mode == growth ]]; then
  source "$here/growth.sh"
  tags=(candidate)
  cases=(10:100)
  variants=(backup)
  if [[ $profile == full ]]; then variants=(empty off legacy regular fast backup); fi
  if [[ ${REVIEW_STRESS:-0} == 1 ]]; then
    cases=(10:1000)
    variants=(regular)
  fi
fi
if [[ ${STUDY:-} == review ]]; then
  cases=(10:1 10:10 10:100 10:1000)
  tags=(reviewed candidate)
  sql <<<"CREATE EXTENSION pg_stat_statements"
fi
if [[ ${STUDY:-} == overlap ]]; then
  [[ $mode == growth ]] || exit 2
  variants=(regular backup)
  tags=(reviewed candidate)
fi
if [[ ${STUDY:-} == qualification ]]; then
  [[ $mode == integrated && $profile == full ]] || exit 2
  cases=(10:1 50:1 100:1 250:1 500:1 timeout:1)
  tags=(base candidate)
fi
for tag in "${tags[@]}"; do
  mkdir "$out/$tag"
  case "$tag" in
    base) ref=0e0ce318df270def50885047888a9c466c83f136 ;;
    reviewed) ref=76e558a1c47950e76ad095b6c7da92732e7017a9 ;;
    candidate) ref=HEAD ;;
  esac
  if [[ ${STUDY:-} == overlap && $tag == reviewed || ${STUDY:-} == review && $tag == candidate ]]; then
    ref=9b310728cf9aa369eecffbab653ed4954ffd1bc1
  fi
  git -C "$root" archive "$ref:apps/api" src package.json | tar -x -C "$out/$tag"
  ln -s "$PWD/node_modules" "$out/$tag/node_modules"
  if [[ $tag == candidate && ${STUDY:-} != review ]]; then cp -r src/. "$out/$tag/src/"; fi
  cp "$here/integrated.fixture" "$out/$tag/src/test/runtime.test.ts"
  echo 'export { durableCooldown } from "../modules/remnawave/panel-cooldown";' >"$out/$tag/src/test/lab-cooldown.ts"
  if [[ $tag != candidate && ${STUDY:-} != overlap ]]; then echo "export const durableCooldown = undefined;" >"$out/$tag/src/test/lab-cooldown.ts"; fi
done
seeded=false
for variant in "${variants[@]}"; do
  if [[ $mode == growth && $variant != empty && $seeded == false ]]; then seed_growth; seeded=true; fi
for sample in "${cases[@]}"; do
  if [[ -n ${ONLY:-} && $sample != "$ONLY" ]]; then continue; fi
  for round in 1 2 3; do
    order=("${tags[@]}")
    if [[ ( ${STUDY:-} == review || ${STUDY:-} == overlap ) && $round == 2 ]]; then order=(candidate reviewed); fi
    if [[ ${STUDY:-} == qualification && $round == 2 ]]; then order=(candidate base); fi
    for tag in "${order[@]}"; do
      if [[ -n ${BUILD:-} && $tag != "$BUILD" ]]; then continue; fi
      if [[ ${STUDY:-} != qualification && $tag == base && $sample != 10:1 && $sample != 100:1 && $sample != 500:1 ]]; then continue; fi
      if [[ $tag != candidate && $sample == timeout:1 ]]; then continue; fi
      name="lab_${tag}_${round}_${sample/:/_}"
      docker exec "$id" createdb -U postgres -T postgres "$name"
      prefix="$out/${variant}_$name"
      if [[ $mode == growth && ${REVIEW_STRESS:-0} == 1 ]]; then
        labdb "$name" <<< 'CREATE EXTENSION IF NOT EXISTS pg_stat_statements'
      fi
      if [[ $mode == growth ]]; then monitor_run & monitor_pid=$!; fi
      (cd "$out/$tag"
        "${lab[@]}" DATABASE_URL="${DATABASE_URL%/*}/$name" ADMIN_ENABLED=true ADMIN_ENCRYPTION_KEY="$(openssl rand -base64 32)" \
         BURST="${BURST:-0}" STUDY="${STUDY:-}" VARIANT="$variant" PREFIX="$prefix" MAIL_QUEUE_KEY="$(openssl rand -base64 32)" WEB_ORIGIN=http://localhost:5173 SAMPLE="$sample" TAG="$tag" REMNAWAVE_ENABLED=true REMNAWAVE_REVISION_MODE=staging \
         REMNAWAVE_STAGING_ORIGIN=https://panel.example.invalid REMNAWAVE_STAGING_LINK_ORIGIN=https://links.example.invalid \
         REMNAWAVE_STAGING_INSTANCE=staging-test REMNAWAVE_STAGING_TOKEN=synthetic REMNAWAVE_STAGING_SQUADS=11111111-1111-4111-8111-111111111111 \
         node node_modules/vitest/vitest.mjs run src/test/runtime.test.ts >"$prefix.log" 2>&1)
      if [[ $mode == growth ]]; then touch "$prefix.done"; wait "$monitor_pid"; inspect_run; fi
      sed -n 's/^.*RM02 {/{/p' "$prefix.log" | tee -a "$out/runs.jsonl"
      if [[ ${STUDY:-} == review ]]; then
        sql >"$prefix.times" <<SQL
SELECT calls,total_exec_time,shared_blks_hit,shared_blks_read FROM pg_stat_statements
WHERE dbid=(SELECT oid FROM pg_database WHERE datname='$name') AND query LIKE '%mzt_panel_cooldown%';
SQL
      fi
      docker exec "$id" dropdb -U postgres "$name"
    done
    if [[ $profile == quick ]]; then break; fi
  done
done
done
