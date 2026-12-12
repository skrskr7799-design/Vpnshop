-- Disposable databases only. Never bypass constraints or disable triggers.
BEGIN;
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_class WHERE oid=to_regclass('pg_temp.rte07_disposable')) THEN
    RAISE EXCEPTION 'Disposable marker required';
  END IF;
END $$;
INSERT INTO "User"(id,"updatedAt") SELECT 'rte7-'||i,now() FROM generate_series(1,25000) i;
INSERT INTO "Subscription"(id,"userId",revision)
  SELECT 'rte7-'||i,'rte7-'||i,2 FROM generate_series(1,25000) i;
INSERT INTO "DesiredAssignment"(id,"subscriptionId",revision,enabled,reason,"createdAt")
  SELECT 'rte7-'||i||'-'||r,'rte7-'||i,r,false,'PERIOD_BOUNDARY',now()
  FROM generate_series(1,25000) i CROSS JOIN generate_series(1,2) r;
SET LOCAL vpnshop.fulfillment_writer='revision-v1';
INSERT INTO "FulfillmentJob"(id,"assignmentId",status,"nextAttemptAt")
  SELECT id,id, (CASE WHEN revision=1 THEN 'SUPERSEDED'
    WHEN i%100=0 THEN 'NEEDS_REVIEW' WHEN i%20=0 THEN 'RETRY_WAIT'
    WHEN i%10=0 THEN 'VERIFY_PENDING' WHEN i%5=0 THEN 'PENDING' ELSE 'CONFIRMED' END)::"JobStatus",
    now()+CASE WHEN i%20=0 AND i%100<>0 THEN interval '1 hour' ELSE -interval '5 minutes' END
  FROM (SELECT id, revision, split_part(id,'-',2)::int AS i FROM "DesiredAssignment" WHERE id LIKE 'rte7-%') d;
INSERT INTO "PanelBinding"("subscriptionId","panelInstance",origin,username,marker,"blockedReason")
  SELECT 'rte7-'||i,'fixture','https://panel.invalid','fixture'||i,'fixture'||i,
    CASE WHEN i%500=0 THEN 'REVIEW' END FROM generate_series(1,25000) i;
INSERT INTO "PanelObservation"(id,"assignmentId","panelInstance",revision,"observedAt",owner,generation,comparison)
  SELECT 'rte7-'||i,'rte7-'||((i-1)%25000+1)||'-2','fixture',2,now()-i*interval '1 second','fixture',1,'MATCHED'
  FROM generate_series(1,100000) i;
INSERT INTO "Plan"(id,code,name,"deviceLimit") VALUES ('rte7','rte7','fixture',3);
INSERT INTO "PlanPrice"(id,"planId","durationMonths",currency,amount) VALUES ('rte7','rte7',1,'RUB',10000);
INSERT INTO "OfferVersion"(id,"planPriceId",version,name,"durationMonths","deviceLimit",currency,amount,"publishedAt")
  VALUES ('rte7','rte7',1,'fixture',1,3,'RUB',10000,now());
INSERT INTO "MerchantAccount"(id,provider,environment,merchant) VALUES ('rte7','PLATEGA','MOCK','rte7');
INSERT INTO "Order"(id,"userId","planId","offerVersionId","checkoutKeyHash","checkoutPolicyVersion","durationMonths","deviceLimit",currency,amount,"expiresAt","updatedAt")
  SELECT 'rte7-'||i,'rte7-'||i,'rte7','rte7',i::text,1,1,3,'RUB',10000,now()+interval '1 hour',now() FROM generate_series(1,25000) i;
INSERT INTO "Payment"(id,"orderId",provider,"externalId",status,amount,currency,"accountId","merchantReference","requestKeyHash",channel,"expiresAt","updatedAt","nextCheckAt")
  SELECT id,id,'PLATEGA',id,(CASE WHEN i%100=0 THEN 'UNKNOWN' ELSE 'SUCCEEDED' END)::"PaymentStatus",
    10000,'RUB','rte7',id,id,'SBP',now()+interval '1 hour',now(),CASE WHEN i%100=1 THEN now()-interval '1 minute' END
  FROM (SELECT 'rte7-'||i id,i FROM generate_series(1,25000) i) s;
INSERT INTO "PaymentTransaction"(id,"accountId","movementKey",kind,"amountMinor",currency,"providerTime",evidence,"externalPaymentId","merchantReference","paymentId")
  SELECT id,'rte7',id,'CAPTURE',10000,'RUB',now(),'LOOKUP',id,id,id FROM "Payment" WHERE "accountId"='rte7' AND status='SUCCEEDED';
INSERT INTO "OrderAllocation"(id,"orderId","captureId","createdAt")
  SELECT id,id,id,now() FROM "PaymentTransaction" WHERE "accountId"='rte7' AND split_part(id,'-',2)::int%100<>2;
COMMIT;
ANALYZE;
