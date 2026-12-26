BEGIN;
-- A finance reader may test an existing linked capture, never inspect raw Inbox data.
CREATE VIEW public.mzt_capture_pending WITH (security_barrier=true) AS
SELECT f.id, p."orderId", EXISTS (
  SELECT FROM public."WebhookEvent" e
  WHERE e."accountId"=f."accountId" AND e."processedAt" IS NULL AND (
    e.payload->>'externalPaymentId' IS NULL
    OR e.payload->>'externalPaymentId'=f."externalPaymentId"
    OR e.payload->>'merchantReference'=f."merchantReference"
    OR e.payload#>>'{movement,originalMovementKey}'=f."movementKey"
    OR e.payload->'movements' @> jsonb_build_array(jsonb_build_object('originalMovementKey',f."movementKey"))
    OR EXISTS (
      SELECT FROM public."Payment" other WHERE other."orderId"=p."orderId" AND other."accountId"=f."accountId"
      AND (other."externalId"=e.payload->>'externalPaymentId' OR other."merchantReference"=e.payload->>'merchantReference')
    )
  )
) AS pending
FROM public.mzt_effective_movement f
JOIN public."Payment" p ON p.id=f."paymentId" AND p."accountId"=f."accountId"
WHERE f.kind='CAPTURE' AND NOT f.conflict;
REVOKE ALL ON public.mzt_capture_pending FROM PUBLIC;
-- Only customer-facing columns. Both arms can restrict by paymentId before
-- reading the latest decision. An enriched link cannot duplicate a raw link.
CREATE VIEW public.mzt_commerce_movement WITH (security_barrier=true) AS
SELECT t.id,t."paymentId",t.kind,t."amountMinor",t.currency,
  COALESCE(t."providerTime",r."providerTime") AS "providerTime", COALESCE(r.conflict,false) AS conflict
FROM public."PaymentTransaction" t LEFT JOIN LATERAL (
  SELECT "providerTime",conflict FROM public."MovementProof"
  WHERE "movementId"=t.id ORDER BY version DESC LIMIT 1
) r ON true WHERE t."paymentId" IS NOT NULL
UNION ALL
SELECT t.id,r."paymentId",t.kind,t."amountMinor",t.currency,
  COALESCE(t."providerTime",r."providerTime"),r.conflict
FROM public."MovementProof" r JOIN public."PaymentTransaction" t ON t.id=r."movementId"
WHERE t."paymentId" IS NULL AND r."paymentId" IS NOT NULL
  AND NOT EXISTS (SELECT FROM public."MovementProof" newer
    WHERE newer."movementId"=r."movementId" AND newer.version>r.version);
REVOKE ALL ON public.mzt_commerce_movement FROM PUBLIC;
COMMIT;
