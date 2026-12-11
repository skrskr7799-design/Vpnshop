-- Synthetic data for the isolated standalone acceptance VM. No provider calls.
BEGIN;
INSERT INTO "User"(id,email,"emailVerifiedAt","updatedAt")
VALUES ('df5-user','df5@example.invalid',now(),now());
INSERT INTO "AuthIdentity"(id,"userId",provider,"providerId","passwordHash","verifiedAt")
SELECT 'df5-login','df5-user','EMAIL',email,"passwordHash",now()
FROM "PendingRegistration" WHERE email='df5@example.invalid';
INSERT INTO "Plan"(id,code,name,"deviceLimit") VALUES ('df5-plan','df5-plan','Synthetic DF-05',5);
INSERT INTO "PlanPrice"(id,"planId","durationMonths",currency,amount)
VALUES ('df5-price','df5-plan',1,'RUB',15000);
INSERT INTO "OfferVersion"(id,"planPriceId",version,name,"durationMonths","deviceLimit",currency,amount,"publishedAt")
VALUES ('df5-offer','df5-price',1,'Synthetic DF-05',1,5,'RUB',15000,now());
INSERT INTO "Order"(id,"userId","planId","offerVersionId","checkoutKeyHash","checkoutPolicyVersion","durationMonths","deviceLimit",currency,amount,"expiresAt","updatedAt")
VALUES ('df5-order','df5-user','df5-plan','df5-offer','df5-checkout',1,1,5,'RUB',15000,now()+interval '10 minutes',now());
INSERT INTO "MerchantAccount"(id,provider,environment,merchant)
VALUES ('df5-merchant','PLATEGA','MOCK','df5-fixture');
INSERT INTO "Payment"(id,"orderId",provider,"externalId",status,amount,currency,"accountId","merchantReference",
                      "requestKeyHash",channel,"expiresAt","paidAt","updatedAt")
VALUES ('df5-payment','df5-order','PLATEGA','df5-external','SUCCEEDED',15000,'RUB','df5-merchant','df5-reference',
        'df5-request','SBP',now()+interval '10 minutes',now(),now());
INSERT INTO "PaymentTransaction"(id,"accountId","movementKey",kind,"amountMinor",currency,evidence,"externalPaymentId",
                                  "merchantReference","providerTime","paymentId")
VALUES ('df5-capture','df5-merchant','df5-capture','CAPTURE',15000,'RUB','LOOKUP','df5-external','df5-reference',now(),'df5-payment');
INSERT INTO "OrderAllocation"(id,"orderId","captureId","createdAt") VALUES ('df5-allocation','df5-order','df5-capture',now());
UPDATE "Order" SET status='FULFILLED',"paidAt"=now(),"fulfilledAt"=now() WHERE id='df5-order';
INSERT INTO "Subscription"(id,"userId") VALUES ('df5-subscription','df5-user');
INSERT INTO "PeriodGrant"(id,"subscriptionId","orderId","allocationId",serial,"startAt","endAt","createdAt","calendarVersion","deviceLimit")
VALUES ('df5-period','df5-subscription','df5-order','df5-allocation',1,now(),now()+interval '30 days',now(),1,5);
INSERT INTO "FulfillmentJob"(id,"orderId",status,"nextAttemptAt","completedAt")
VALUES ('df5-job','df5-order','DONE',now(),now());
COMMIT;
