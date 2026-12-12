# Sourced only by the isolated deployment acceptance harness.
monitor_hash() {
  sql -c "SELECT md5(pg_get_viewdef('public.mzt_operational_metrics'::regclass))"
}
monitor_check() {
  local expected=$1 age=$2 definition
  definition=$(monitor_hash)
  [[ $definition == "$expected" ]]
  sql -v age="$age" <<'SQL' | grep -qx t
SET ROLE mzt_monitor;
SELECT panel_observation_age_seconds = :age AND oldest_ready_seconds = 0
  AND pg_typeof(worker_heartbeat_age_seconds)='double precision'::regtype
  AND pg_typeof(panel_observation_age_seconds)='double precision'::regtype
  AND pg_typeof(wal_archive_age_seconds)='double precision'::regtype
  AND EXISTS (SELECT FROM pg_class WHERE oid='public.mzt_operational_metrics'::regclass
    AND relowner='mzt_migrator'::regrole AND 'security_barrier=true'=ANY(reloptions))
  AND (SELECT relrowsecurity FROM pg_class WHERE oid='"User"'::regclass)
  AND NOT has_table_privilege('"User"', 'SELECT')
  AND NOT has_table_privilege('"Payment"', 'SELECT')
  AND NOT has_table_privilege('"WorkerHeartbeat"', 'SELECT')
FROM mzt_operational_metrics;
SQL
  echo "::notice title=Monitoring SQL::$phase definition=$definition missing-panel=$age"
}
monitor_expected() {
  # Parse the checked-out candidate independently of the installed launcher.
  {
    echo 'BEGIN; SET LOCAL ROLE mzt_migrator;'
    sed -n '/^CREATE OR REPLACE VIEW mzt_operational_metrics /,/;$/p' "$fixtures/../db/grants.sql" |
      sed '1cCREATE TEMP VIEW expected_definition AS'
    echo "SELECT md5(pg_get_viewdef('pg_temp.expected_definition'::regclass)); ROLLBACK;"
  } | sql
}
monitor_version() {
  sql -c "SELECT xmin FROM pg_rewrite WHERE ev_class='public.mzt_operational_metrics'::regclass AND rulename='_RETURN'"
}

monitor_core() {
  # The caller already stopped Single on an exclusive hosted runner. Keep its
  # volumes, retire its fixed networks and use a distinct Core project.
  phase='Core private link on disposable interface'
  [[ -z $(docker ps -q --filter label=com.docker.compose.project=vpnshop-single) ]]
  [[ -z $(docker ps -aq --filter label=com.docker.compose.project=vpnshop-core) ]]
  [[ -z $(docker volume ls -q --filter label=com.docker.compose.project=vpnshop-core) ]]
  docker rm -f "$proxy" >/dev/null
  proxy=
  docker ps -aq --filter label=com.docker.compose.project=vpnshop-single | xargs -r docker rm >/dev/null
  docker network ls -q --filter label=com.docker.compose.project=vpnshop-single | xargs -r docker network rm >/dev/null
  sudo -n mv "$root" "$tmp/single-root"
  sudo -n mv "$cli" "$tmp/single-cli"
  test_project=vpnshop-core
  sudo -n ip address add 100.92.0.1/32 dev lo
  sudo -n python3 "$harness" run --archive "$legacy_archive" "$tmp/previous/vpnshop.sh" install "$previous" --role core
  set_setting MZT_DEPLOY_ENV staging
  set_setting PUBLIC_ORIGIN https://public.mzt.test
  set_setting ADMIN_HOSTNAME admin.mzt.test
  set_setting ADMIN_ORIGIN "https://admin.mzt.test:$admin_port"
  set_setting ADMIN_BIND_IP 127.0.0.1
  set_setting ADMIN_ACCESS_MODE local
  set_setting ADMIN_CLIENT_CIDRS '127.0.0.1/32,172.30.74.1/32'
  set_setting ADMIN_TLS_PORT "$admin_port"
  set_setting CORE_LISTEN_IP 100.92.0.1
  set_setting EDGE_PEER_IP 100.92.0.2
  install_tls admin old
  openssl rand -base64 32 | sudo -n sh -c "umask 077; cat > '$root/secrets/logical_key'; chown 999:999 '$root/secrets/logical_key'; chmod 0400 '$root/secrets/logical_key'"
  vp up
  monitor_check "$legacy_view" 0
  sql <"$fixtures/v2_bundle_acceptance.sql"
  sql <"$fixtures/../backup/control-totals.sql" >"$tmp/core-original"
  vp backup
  local backup restore_id db
  backup=$(sudo -n ls "$root/backups" | sort | head -n1)
  db=$(db_identity)
  phase='Core update with published CLI'
  update_candidate
  monitor_check "$legacy_view" 0
  vp up
  monitor_check "$target_view" -1
  [[ $(db_identity) == "$db" ]]
  phase='Core logical restore of predecessor backup'
  python3 "$harness" confirm 'Type the backup ID to confirm' "$backup" sudo -n "$cli" restore "$backup"
  restore_id=$(sudo -n jq -er .scratch "$root/state/pending-update")
  monitor_check "$target_view" -1
  sql <"$fixtures/../backup/control-totals.sql" | cmp "$tmp/core-original" -
  python3 "$harness" confirm 'Type the restore ID' "$restore_id" sudo -n "$cli" restore-finish "$restore_id"
  phase='Core rollback with explicit order'
  python3 "$harness" confirm 'Confirm the reviewed rollback order' "$previous core-first" sudo -n "$cli" rollback --order core-first --yes
  monitor_check "$legacy_view" 0
  sql <"$fixtures/../backup/control-totals.sql" | cmp "$tmp/core-original" -
  vp down
}
