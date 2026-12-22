# Per-process sampling in the same ephemeral PostgreSQL as the other RM studies.
# Never launch SMTP, payments or panel requests. No outbox items are seeded.
sql <<'SQL'
CREATE TABLE rm01_disposable (id int);
SQL
"${lab[@]}" ADMIN_ENABLED=true ADMIN_ENCRYPTION_KEY="$(openssl rand -base64 32)" \
  MAIL_QUEUE_KEY="$(openssl rand -base64 32)" BILLING_MODE=disabled HOST=127.0.0.1 \
  node --require tsx/cjs <"$here/connections.cjs" >"$out/pools.jsonl" 2>"$out/pools.log"
