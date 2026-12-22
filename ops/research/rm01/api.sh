# Sourced only from run.sh in a newly migrated disposable cluster.
sql <<'SQL'
CREATE TABLE rm01_disposable (id int);
CREATE EXTENSION pg_stat_statements;
SQL
seed 1 1000 >"$out/seed"
mkdir "$out/project"
if [[ ${STUDY:-} == original ]]; then
  git -C "$root" archive 9b310728cf9aa369eecffbab653ed4954ffd1bc1:apps/api src package.json | tar -x -C "$out/project"
else
  cp -r src package.json "$out/project/"
fi
ln -s "$PWD/node_modules" "$out/project/node_modules"
cp "$here/api.fixture" "$out/project/src/test/api.test.ts"
for rep in 1 2 3; do
  name=lab_api_$rep
  docker exec "$id" createdb -U postgres -T postgres "$name"
  docker exec "$id" cat /sys/fs/cgroup/cpu.stat >"$out/$rep.before"
  (
    cd "$out/project"
    "${lab[@]}" TAILS="${TAILS:-0}" DATABASE_URL="${DATABASE_URL%/*}/$name?connection_limit=5" ADMIN_ENABLED=true ADMIN_ENCRYPTION_KEY="$(openssl rand -base64 32)" \
      WEB_ORIGIN=http://localhost:5173 node node_modules/vitest/vitest.mjs run src/test/api.test.ts >"$out/$rep.log" 2>&1
  )
  docker exec "$id" cat /sys/fs/cgroup/cpu.stat >"$out/$rep.after"
  docker exec "$id" cat /sys/fs/cgroup/memory.stat >"$out/$rep.memory"
  sed -n 's/^.*RM04 {/{/p' "$out/$rep.log" >"$out/$rep.jsonl"
  docker exec "$id" dropdb -U postgres "$name"
  if [[ $profile == quick ]]; then break; fi
done
