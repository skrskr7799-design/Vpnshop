-- Deploy with application writers drained. No new tables, permissions or data changes.
CREATE INDEX "DesiredAssignment_paused_idx" ON "DesiredAssignment" (id)
  WHERE enabled AND cardinality("internalSquads") = 0;
CREATE INDEX "NotificationOutbox_deadline_idx" ON "NotificationOutbox"
  (LEAST("expiresAt", CASE WHEN attempts < 6 THEN GREATEST("dueAt", "leaseUntil") END));
CREATE INDEX "NotificationOutbox_expiresAt_idx" ON "NotificationOutbox" ("expiresAt");
CREATE INDEX "PanelObservation_observedAt_idx" ON "PanelObservation" ("observedAt");
