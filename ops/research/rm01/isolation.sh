sql <<SQL
CREATE TABLE rm01_disposable(id int);
ALTER ROLE mzt_monitor LOGIN PASSWORD '$pw';
SQL
"${lab[@]}" DATABASE_URL="postgresql://mzt_monitor:$pw@127.0.0.1:$port/postgres?connection_limit=3" \
  FIXTURE_OWNER="$DATABASE_URL" node --require tsx/cjs <"$here/isolation.cjs" >"$out/isolation.jsonl"
