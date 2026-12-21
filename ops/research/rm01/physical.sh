# Disposable PostgreSQL 17 control, local archive only. No production repository.
source "$here/growth.sh"
seed_growth
for round in 1 2 3; do
  docker exec -i -u postgres "$id" sh -se -- "$round" >"$out/physical-$round" 2>&1 <<'INNER'
set -eu
round=$1
cd /lab
work="/lab/r$round"
mkdir "$work"
cd "$work"
psql -XqAt -vON_ERROR_STOP=1 -d postgres -c 'SELECT count(*) FROM "PanelObservation"' | grep -qx "$((250000+(round-1)*5000))"
busybox time -v pg_basebackup -D full -c fast -X stream
pg_verifybackup full
psql -XqAt -vON_ERROR_STOP=1 -d postgres <<SQL
SELECT mzt_panel_cooldown('physical-$round',3600000);
INSERT INTO "PanelObservation"(id,"assignmentId","panelInstance",revision,"observedAt",owner,generation,comparison)
SELECT 'extra$round-'||i,'d1','lab',1,now(),'test',i,'MATCHED' FROM generate_series(1,5000)i;
CHECKPOINT;
SQL
busybox time -v pg_basebackup -D delta --incremental=full/backup_manifest -c fast -X stream
psql -XqAt -vON_ERROR_STOP=1 -d postgres <<SQL
SELECT mzt_panel_cooldown('replay-$round',3600000);
SELECT pg_create_restore_point('lab_stop_$round');
SELECT mzt_panel_cooldown('after-$round',3600000);
SELECT pg_switch_wal();
SQL
busybox time -v pg_combinebackup full delta -o restored
pg_verifybackup restored
du -sk full delta restored /lab/archive
touch restored/recovery.signal
cat >> restored/postgresql.auto.conf <<CFG
archive_mode = off
listen_addresses = ''
port = 55432
restore_command = 'cp /lab/archive/%f %p'
recovery_target_name = 'lab_stop_$round'
recovery_target_action = 'promote'
CFG
busybox time -v pg_ctl -w -D "$work/restored" -l "$work/recovery.log" start
for i in $(seq 60); do
  if psql -p 55432 -XAt -d postgres -c 'SELECT pg_is_in_recovery()' | grep -qx f; then break; fi
  sleep 1
done
psql -p 55432 -XqAt -vON_ERROR_STOP=1 -d postgres <<SQL
DO \$\$ BEGIN
  IF pg_is_in_recovery() OR NOT EXISTS(SELECT FROM "PanelCooldown" WHERE instance='replay-$round')
    OR EXISTS(SELECT FROM "PanelCooldown" WHERE instance='after-$round')
    OR (SELECT count(*) FROM "PanelObservation")<>250000+$round*5000
    OR has_table_privilege('mzt_monitor','"PanelBinding"','SELECT')
    THEN RAISE EXCEPTION 'Bad recovery point'; END IF;
END \$\$;
SET ROLE mzt_monitor;
SELECT * FROM mzt_runtime_metrics;
SQL
pg_ctl -w -D "$work/restored" stop
echo "PITR verified"
INNER
  if [[ $profile == quick ]]; then break; fi
done
