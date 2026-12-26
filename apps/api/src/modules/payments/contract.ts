import { z } from "zod";
import type { MerchantEnvironment } from "@prisma/client";
import type { PaymentChannel } from "@vpn/shared";
import type { Observation } from "./provider";

export const scales = Object.freeze({ RUB: 2, USD: 2, XTR: 0 } as const);
export type Asset = keyof typeof scales;
export type Money = Readonly<{ asset: Asset; scale: number; minor: string }>;
export function money(asset: Asset, units: bigint | string): Money {
  const minor = String(units);
  if ((typeof units !== "string" && typeof units !== "bigint") || !Object.hasOwn(scales, asset) || !/^(0|[1-9][0-9]{0,17})$/.test(minor)) throw new RangeError("Invalid money");
  return Object.freeze({ asset, scale: scales[asset], minor });
}
export function orderMoney(asset: Asset, amount: number) {
  if (!Number.isInteger(amount) || amount < 1 || amount > 2147483647) throw new RangeError("Invalid commercial amount");
  return money(asset, BigInt(amount));
}
export type MonetaryBreakdown = { amount: Money; fee?: Money; refund?: Money; settlement?: Money };
export const providerId = z.string().regex(/^[A-Z][A-Z0-9_]{1,47}$/);
const opaque = z.string().regex(/^[a-zA-Z0-9_.:-]{1,256}$/);
export const actionSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("REDIRECT"), url: z.url().max(2048) }),
  z.strictObject({ type: z.literal("NATIVE_INVOICE"), handle: opaque }),
  z.strictObject({ type: z.literal("QR_CODE"), data: z.string().regex(/^[A-Za-z0-9_-]{1,1024}$/) }),
  z.strictObject({ type: z.literal("PAYMENT_INSTRUCTIONS"), reference: opaque }),
  z.strictObject({ type: z.literal("WAIT") }), z.strictObject({ type: z.literal("NONE") }),
]);
export type NextAction = z.infer<typeof actionSchema>;
export function trustedAction(input: unknown, origins: readonly string[]) {
  const action = actionSchema.parse(input);
  if (action.type === "REDIRECT") {
    const url = new URL(action.url);
    if (url.protocol !== "https:" || !origins.includes(url.origin) || url.username || url.password)
      throw new ProviderError("MALFORMED", "POSSIBLE");
  }
  return action;
}

export type Effect = "NONE" | "POSSIBLE" | "KNOWN";
export class ProviderError extends Error {
  constructor(readonly code: "UNSUPPORTED" | "REJECTED" | "INVALID" | "AUTH" | "RATE_LIMIT" | "TRANSIENT" | "CONFLICT" | "MALFORMED",
    readonly effect: Effect = "POSSIBLE", readonly retryAfterMs?: number) { super(code); }
}
export type SalesChannel = "WEB" | "BOT" | "MINI_APP";
type Refund = { externalId: string; refundReference: string; operationKey: string; amount: Money };
export type VerifiedEvent = { eventKey: string; observation: Observation };
type Inputs = {
  createPayment: { reference: string; amount: Money; method: PaymentChannel; expiresAt: Date };
  retrievePayment: string; findByReference: string; cancelUnpaid: string;
  verifyIncoming: { headers: Record<string,string|string[]|undefined>; bytes: Buffer };
  refundFull: Refund; refundPartial: Refund; retrieveRefund: string; observeDispute: string;
  listStatement: { from: Date; to: Date; cursor?: string }; probeHealth: undefined;
};
export type Capability = keyof Inputs;
export type ProviderDescriptor = Readonly<{
  providerId: string; adapterVersion: string; schemaVersion: number;
  contracts: Partial<Record<Capability, readonly string[]>>;
  methods: readonly PaymentChannel[]; assets: readonly Asset[]; actions: readonly NextAction["type"][];
  origins: readonly string[];
}>;
export type PinnedContext = Readonly<{
  providerId: string; environment: MerchantEnvironment; accountId: string; merchant: string;
  adapterVersion: string; revision: number; policyRevision: number; schemaVersion: number;
  api: Partial<Record<Capability,string>>; secretRef: string; keyVersion: number;
  verified: readonly Capability[]; salesChannel: SalesChannel;
}>;
export type RefundResult = {status:"PROCESSING";providerRefundId:string} | {status:"NO_EFFECT"} | {status:"OBSERVED";observation:Observation} | null;
type Outputs = {
  refundFull: RefundResult; refundPartial: RefundResult; retrieveRefund: RefundResult;
  createPayment: { externalPaymentId: string; action: NextAction };
  verifyIncoming: VerifiedEvent; listStatement: { rows: Observation[]; cursor?: string; completeTo?: Date; finalTo?: Date };
  probeHealth: boolean;
};
type Result<K extends Capability> = K extends keyof Outputs ? Outputs[K] : Observation | null;
type Ports = { [K in Capability]: (ctx: PinnedContext, input: Inputs[K]) => Promise<Result<K>> };
export type Provider = { descriptor: ProviderDescriptor; ports: Pick<Ports,"createPayment"> & Partial<Ports> };
export function invoke<K extends Capability>(provider: Provider, ctx: PinnedContext, op: K, input: Inputs[K]): Promise<Result<K>> {
  const d = provider.descriptor;
  const port = provider.ports[op] as Ports[K] | undefined;
  if (process.env.NODE_ENV !== "test" || ctx.environment !== "MOCK" || !port || ctx.providerId !== d.providerId || ctx.adapterVersion !== d.adapterVersion ||
      ctx.schemaVersion !== d.schemaVersion || !ctx.verified.includes(op) ||
      !d.contracts[op]?.includes(ctx.api[op] ?? "")) throw new ProviderError("UNSUPPORTED", "NONE");
  return port(ctx, input);
}
