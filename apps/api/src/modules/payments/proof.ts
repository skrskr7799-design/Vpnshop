import type { PaymentEvidence, PaymentTransaction } from "@prisma/client";
import { sha256 } from "../../lib/crypto";
import type { Observation, PaymentMovement } from "./provider";
import type { Db } from "./store";

type Effective = PaymentTransaction & { conflict: boolean; version: number };
export async function effective(db: Db, id: string) {
  const [row] = await db.$queryRaw<Effective[]>`SELECT * FROM mzt_effective_movement WHERE id=${id}`;
  if (!row) throw new Error("Missing financial movement");
  return row;
}

// Caller holds the account and invoice locks. No user or staff supplied assertions.
export async function preserveProof(db: Db, fact: PaymentTransaction, observation: Observation,
  movement: PaymentMovement, source: PaymentEvidence, sourceKey: string, matchedId: string | undefined) {
  const prior = await effective(db, fact.id);
  const { merchantReference, externalPaymentId } = observation;
  const assertion = { merchantReference, externalPaymentId, movement };
  const incoming = movement.providerTime ? new Date(movement.providerTime) : null;
  const conflict = prior.conflict || fact.kind !== movement.kind || fact.amountMinor !== BigInt(movement.amountMinor) ||
    fact.currency !== movement.currency || fact.externalPaymentId !== externalPaymentId ||
    fact.originalMovementKey !== movement.originalMovementKey ||
    !!(prior.merchantReference && merchantReference && prior.merchantReference !== merchantReference) ||
    !!(prior.paymentId && matchedId && prior.paymentId !== matchedId) ||
    !!(prior.providerTime && incoming && +prior.providerTime !== +incoming);
  const decision = {
    paymentId: prior.paymentId ?? (!conflict ? matchedId ?? null : null),
    merchantReference: prior.merchantReference ?? (!conflict ? merchantReference : null),
    providerTime: prior.providerTime ?? (!conflict ? incoming : null),
    conflict,
  };
  const digest = sha256(JSON.stringify([assertion, matchedId ?? null]));
  const saved = await db.movementProof.createMany({ data: [{
    movementId: fact.id, version: prior.version + 1, source, sourceKey, assertion, digest, ...decision,
  }], skipDuplicates: true });
  const enriched = !conflict && !!saved.count && ((!prior.providerTime && !!decision.providerTime) ||
    (!prior.paymentId && !!decision.paymentId) || (!prior.merchantReference && !!decision.merchantReference));
  return { fact: saved.count ? { ...prior, ...decision, version:prior.version+1 } : prior, enriched };
}

export async function resolveMissingProof(db: Db, fact: Effective, now: Date) {
  if (fact.kind !== "CAPTURE" || !fact.paymentId || !fact.providerTime || !fact.merchantReference || fact.conflict) return;
  // Close only barriers recording missing fields of this exact movement.
  await db.$executeRaw`UPDATE "PaymentCase" SET status='RESOLVED', "nextCheckAt"=NULL,
    "updatedAt"=greatest("updatedAt"+interval '1 millisecond',${now}),
    history=history || jsonb_build_array(jsonb_build_object('episode',episode,'status','RESOLVED',
      'reason','PROOF_ENRICHED','at',${now.toISOString()}::text))
    WHERE "accountId"=${fact.accountId} AND "objectKey"=${"movement:"+fact.movementKey}
      AND status<>'RESOLVED' AND reason IN ('MISSING_CAPTURE_TIME','MISSING_PAYMENT_LINK')`;
  await db.payment.update({where:{id:fact.paymentId},data:{allocationCheckAt:now}});
}
