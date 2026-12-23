# Sourced only from run.sh in a newly migrated disposable cluster.
sql <<'SQL'
CREATE TABLE rm01_disposable (id int);
CREATE EXTENSION pg_stat_statements;
SQL
seed 1 1000 >"$out/seed"
run_trial() {
  local variant=$1 rep=$2 dir="$out/$1"
  if [[ ${STUDY:-} != qualification && ${STUDY:-} != settle ]]; then dir=$out; fi
  if [[ ! -d $dir/project ]]; then
    mkdir -p "$dir/project"
    case "$variant" in
      primary|original)
        local ref=9b310728cf9aa369eecffbab653ed4954ffd1bc1
        if [[ $variant == primary ]]; then ref=0e0ce318df270def50885047888a9c466c83f136; fi
        git -C "$root" archive "$ref:apps/api" src package.json | tar -x -C "$dir/project" ;;
      *) cp -r src package.json "$dir/project/" ;;
    esac
    ln -s "$PWD/node_modules" "$dir/project/node_modules"
    cp "$here/api.fixture" "$dir/project/src/test/api.test.ts"
    if [[ $variant == primary ]]; then
      # These two modules postdate RM-01. Do not borrow a later implementation.
      sed -i '/^import .*panel-cooldown/d; /^import .*operational-metrics/d; /    const panel=durableCooldown/,+1d; /    const meter=/,/    output({blocked:/d' "$dir/project/src/test/api.test.ts"
    fi
  fi
  name=lab_api_$rep
  docker exec "$id" createdb -U postgres -T postgres "$name"
  docker exec "$id" cat /sys/fs/cgroup/cpu.stat >"$dir/$rep.before"
  (
    cd "$dir/project"
    "${lab[@]}" STUDY="${STUDY:-}" TAILS="${TAILS:-0}" DATABASE_URL="${DATABASE_URL%/*}/$name?connection_limit=5" ADMIN_ENABLED=true ADMIN_ENCRYPTION_KEY="$(openssl rand -base64 32)" \
      WEB_ORIGIN=http://localhost:5173 node node_modules/vitest/vitest.mjs run src/test/api.test.ts >"$dir/$rep.log" 2>&1
  )
  docker exec "$id" cat /sys/fs/cgroup/cpu.stat >"$dir/$rep.after"
  docker exec "$id" cat /sys/fs/cgroup/memory.stat >"$dir/$rep.memory"
  sed -n 's/^.*RM04 {/{/p' "$dir/$rep.log" >"$dir/$rep.jsonl"
  docker exec "$id" dropdb -U postgres "$name"
}
for rep in 1 2 3; do
  if [[ ${STUDY:-} == qualification ]]; then
    case "$rep" in
      1) order=(primary original candidate) ;;
      2) order=(candidate primary original) ;;
      3) order=(original candidate primary) ;;
    esac
    for variant in "${order[@]}"; do run_trial "$variant" "$rep"; done
  elif [[ ${STUDY:-} == settle ]]; then
    order=(original candidate)
    if [[ $rep == 2 ]]; then order=(candidate original); fi
    for variant in "${order[@]}"; do run_trial "$variant" "$rep"; done
  elif [[ ${STUDY:-} == original ]]; then
    run_trial original "$rep"
  else
    run_trial candidate "$rep"
  fi
  if [[ $profile == quick ]]; then break; fi
done
