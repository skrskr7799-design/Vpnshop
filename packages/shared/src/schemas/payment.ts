import { z } from "zod";

const uuid = z.uuid().transform(id => id.toLowerCase());
const timestamp = z.iso.datetime();
export const paymentChannelSchema = z.enum(["CARD", "SBP"]);
export type PaymentChannel = z.infer<typeof paymentChannelSchema>;
export const createPaymentSchema = z.strictObject({ channel: paymentChannelSchema });
export const paymentParamsSchema = z.strictObject({ id: uuid, paymentId: uuid });
export const paymentAttemptSchema = z.strictObject({
  id: uuid, channel: paymentChannelSchema, status: z.enum([
    "CREATED", "SUBMITTING", "AWAITING_CUSTOMER", "PROCESSING", "UNKNOWN", "SUCCEEDED", "FAILED", "EXPIRED", "CANCELED",
  ]),
  createdAt: timestamp, updatedAt: timestamp, expiresAt: timestamp, reasonCode: z.string().nullable(),
});
export const paymentResponseSchema = z.strictObject({
  attempt: paymentAttemptSchema,
  nextAction: z.discriminatedUnion("type", [
    z.strictObject({ type: z.literal("WAIT") }),
    z.strictObject({ type: z.literal("REDIRECT"), url: z.url(), expiresAt: timestamp }),
  ]),
});
