-- Snapshot only. No table, trigger, history rewrite or new index.
CREATE VIEW public.mzt_runtime_metrics WITH (security_barrier=true) AS
WITH clock AS (SELECT statement_timestamp() AT TIME ZONE 'UTC' AS t),
current_jobs AS (
  SELECT j.status, j."nextAttemptAt" AS due, j."completedAt", a."grantId",
    l."jobId" IS NULL OR l."expiresAt" <= statement_timestamp() AS free,
    NOT s."legacyUnverified" AND (NOT a.enabled OR s."adoptedProfile" OR cardinality(a."internalSquads")>0 OR
       (b."remoteUserId" IS NOT NULL AND b."confirmedRevision" IS NOT NULL)) AS eligible,
    a.enabled AND NOT s."adoptedProfile" AND cardinality(a."internalSquads")=0 AND
       b."remoteUserId" IS NULL AND NOT coalesce(b."createDispatched",false) AS paused,
    a."createdAt" AS projected, b."contactTransition" AS transition
  FROM public."Subscription" s
  LEFT JOIN LATERAL (SELECT * FROM public."DesiredAssignment" a
    WHERE a."subscriptionId"=s.id AND a.revision=s.revision OFFSET 0) a ON true
  LEFT JOIN LATERAL (SELECT * FROM public."FulfillmentJob" j WHERE j."assignmentId"=a.id OFFSET 0) j ON true
  LEFT JOIN public."FulfillmentLease" l ON l."userId"=s."userId"
  LEFT JOIN public."PanelBinding" b ON b."subscriptionId"=s.id
), work AS (
  SELECT *, eligible AND free AND (status='RUNNING' OR
    (status IN ('PENDING','CONFIRMED','RETRY_WAIT','VERIFY_PENDING') AND due<=t)) AS ready
  FROM current_jobs CROSS JOIN clock
)
SELECT
  count(*) FILTER(WHERE ready) AS jobs_ready,
  count(*) FILTER(WHERE status IN ('PENDING','CONFIRMED','VERIFY_PENDING','RETRY_WAIT') AND due>t) AS jobs_delayed,
  count(*) FILTER(WHERE status='RUNNING') AS jobs_running,
  count(*) FILTER(WHERE status='RUNNING' AND free) AS jobs_abandoned,
  count(*) FILTER(WHERE status IN ('VERIFY_PENDING','RETRY_WAIT')) AS jobs_retry,
  count(*) FILTER(WHERE status='NEEDS_REVIEW') AS jobs_review,
  count(*) FILTER(WHERE paused) AS assignments_paused,
  greatest(0,extract(epoch FROM max(t-projected) FILTER(WHERE paused)))::float8 AS paused_age_seconds,
  greatest(0,extract(epoch FROM max(t-due) FILTER(WHERE ready)))::float8 AS ready_lag_seconds,
  greatest(0,extract(epoch FROM max(t-due) FILTER(WHERE ready AND status='CONFIRMED')))::float8 AS drift_lag_seconds,
  greatest(0,extract(epoch FROM max(t-due) FILTER(WHERE ready AND "completedAt" IS NULL AND
    EXISTS (SELECT FROM public."PeriodGrant" g WHERE g.id=work."grantId" AND g."allocationId" IS NOT NULL))))::float8 AS paid_ready_lag_seconds,
  count(*) FILTER(WHERE transition->>'status'='REVIEW') AS contact_reviews,
  count(*) FILTER(WHERE transition->>'status'='REVIEW' AND transition->>'reviewSinceMs' IS NULL) AS contact_review_age_unknown,
  greatest(0,extract(epoch FROM statement_timestamp())-min((transition->>'reviewSinceMs')::float8)
    FILTER(WHERE transition->>'status'='REVIEW' AND transition->>'reviewSinceMs' ~ '^[0-9]{1,15}$')/1000)::float8 AS contact_review_age_seconds,
  (SELECT greatest(0,extract(epoch FROM (statement_timestamp() AT TIME ZONE 'UTC')-min("nextBoundaryAt")))::float8
    FROM public."Subscription") AS calendar_lag_seconds,
  (SELECT greatest(0,extract(epoch FROM (statement_timestamp() AT TIME ZONE 'UTC')-min("dueAt")))::float8
    FROM public."OfferPublication" WHERE status='SCHEDULED') AS publication_lag_seconds,
  (SELECT count(*) FROM public."PanelAccessAction" WHERE status IN ('QUEUED','DISPATCHED')) AS access_backlog,
  (SELECT count(*) FROM public."PanelAccessAction" WHERE status IN ('QUEUED','DISPATCHED')
    AND "checkAt"<=statement_timestamp() AT TIME ZONE 'UTC') AS access_due,
  (SELECT count(*) FROM public."PanelInventoryFinding" WHERE "adoptionState"='QUEUED') AS adoption_backlog,
  (SELECT count(*) FROM public."PanelInventoryFinding" WHERE "adoptionState"='QUEUED'
    AND ("adoptionLeaseUntil" IS NULL OR "adoptionLeaseUntil"<=statement_timestamp())) AS adoption_due,
  (SELECT greatest(0,extract(epoch FROM max(until)-statement_timestamp()))::float8 FROM public."PanelCooldown") AS panel_cooldown_seconds,
  (SELECT count(*) FROM public."PanelCooldown" WHERE until>statement_timestamp()) AS panel_cooldowns_active
FROM work;

CREATE VIEW public.mzt_mail_metrics WITH (security_barrier=true) AS
WITH messages AS (
  SELECT attempts, greatest("dueAt","leaseUntil") AS available, statement_timestamp() AT TIME ZONE 'UTC' AS t
  FROM public."NotificationOutbox" WHERE "expiresAt">statement_timestamp() AT TIME ZONE 'UTC'
)
SELECT count(*) FILTER(WHERE attempts<6 AND available<=t) AS mail_available,
  count(*) FILTER(WHERE attempts<6 AND available>t) AS mail_delayed,
  count(*) FILTER(WHERE attempts>=6) AS mail_exhausted,
  greatest(0,extract(epoch FROM max(t-available) FILTER(WHERE attempts<6)))::float8 AS mail_ready_seconds
FROM messages;

CREATE VIEW public.mzt_routine_metrics WITH (security_barrier=true) AS
WITH tasks AS (
  SELECT "discoveryUserId" IS NOT NULL AS targeted,
    greatest("dueAt","leaseUntil") AS due FROM public."PanelInventory" WHERE status IN ('QUEUED','RUNNING')
), campaign AS (
  SELECT id,total FROM public."AudienceCampaign" WHERE "completedAt" IS NULL
)
SELECT greatest(0,extract(epoch FROM (statement_timestamp() AT TIME ZONE 'UTC')-min(due) FILTER(WHERE targeted)))::float8 AS discovery_lag_seconds,
  greatest(0,extract(epoch FROM (statement_timestamp() AT TIME ZONE 'UTC')-min(due) FILTER(WHERE NOT targeted)))::float8 AS inventory_lag_seconds,
  (SELECT coalesce(sum(total),0)::bigint FROM campaign) AS campaign_recipients,
  (SELECT count(*) FROM campaign c JOIN public."AudienceCampaignRecipient" r ON r."campaignId"=c.id
    WHERE r.status='PENDING') AS campaign_pending
FROM tasks;
