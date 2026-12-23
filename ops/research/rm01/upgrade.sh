# Independent v2.6.7 database in the disposable cluster only.
old=0e0ce318df270def50885047888a9c466c83f136
git -C "$root" archive "$old:apps/api" prisma | tar -x -C "$out"
docker exec "$id" createdb -U postgres old
oldsql() { docker exec -i "$id" psql -U postgres -d old -XqAt -vON_ERROR_STOP=1; }
DATABASE_URL="${DATABASE_URL%/*}/old" pnpm exec prisma migrate deploy --schema "$out/prisma/schema.prisma" >"$out/old"
git -C "$root" show "$old:ops/db/grants.sql" | oldsql
# Reuse the seed helper on the legacy schema.
sql() { oldsql; }
seed 1 100 >"$out/seed"
fingerprint() {
  for table in User Subscription DesiredAssignment FulfillmentJob NotificationOutbox; do
    sql <<<"SELECT count(*),md5(string_agg(row_to_json(t)::text,',' ORDER BY id)) FROM \"$table\" t"
  done
}
history() { sql <<<"SELECT migration_name,checksum FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name"; }
fingerprint >"$out/pre"
history >"$out/before"
docker exec "$id" pg_dump -U postgres old -Fc >"$out/pre.dump"
docker exec "$id" createdb -U postgres restored
docker exec -i "$id" pg_restore --exit-on-error -U postgres -d restored <"$out/pre.dump"
(sql() { docker exec -i "$id" psql -U postgres -d restored -XqAt -vON_ERROR_STOP=1; }; fingerprint) | diff "$out/pre" -
for step in first second; do
  DATABASE_URL="${DATABASE_URL%/*}/old" pnpm exec prisma migrate deploy >"$out/$step.log"
  history >"$out/$step"
  fingerprint | diff "$out/pre" -
done
cmp "$out/first" "$out/second"
head -n -2 "$out/first" | diff "$out/before" -
tail -2 "$out/first" | cut -d'|' -f1 | diff - <(printf '%s\n' 20261224000100_panel_cooldown 20261225000100_runtime_metrics)
sql <"$root/ops/db/grants.sql"
sql <<'SQL'
SELECT mzt_panel_cooldown('old-panel',3600000);
SELECT 1/(1-sign(mzt_panel_cooldown('new-panel',0)));
SET ROLE mzt_monitor;
SELECT 1/((jobs_delayed=100 AND jobs_ready=0 AND panel_cooldowns_active=1)::int) FROM mzt_runtime_metrics;
SELECT 1/((mail_delayed=100 AND mail_available=0)::int) FROM mzt_mail_metrics;
SELECT 1/((NOT has_table_privilege(current_user,'"PanelCooldown"','SELECT')
 AND NOT has_table_privilege(current_user,'"PanelBinding"','SELECT'))::int);
SQL
echo "Upgrade and replay verified"
