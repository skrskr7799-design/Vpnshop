import { paymentResponseSchema,type PaymentChannel } from "@vpn/shared/payment";
import { accountError } from "./errors";
import { ApiError } from "../../api/ApiError";

/** Checkout only consumes the order reference; never interpret it as payment. */
export function checkoutOrderId(value:unknown):string {
  if(!value || typeof value!=="object" || Array.isArray(value) || !("orderId" in value) ||
      typeof value.orderId!=="string" || !value.orderId.trim()) throw new Error("Invalid checkout receipt");
  return value.orderId;
}
export function paymentReceipt(value:unknown,channel:PaymentChannel){
  const result=paymentResponseSchema.parse(value);
  if(result.attempt.channel!==channel)throw new Error("Invalid payment channel");
  if(result.nextAction.type==="REDIRECT" && (result.attempt.status!=="AWAITING_CUSTOMER" ||
    new URL(result.nextAction.url).protocol!=="https:"))throw new Error("Invalid payment redirect");
  return result;
}
export function commerceFailure(error:unknown,operation:"checkout"|"payment",replay:boolean){
  const presentation=accountError(error,operation,replay);
  return {presentation,unknown:presentation.outcome==="unknown",
    blocked:error instanceof ApiError && error.code==="IDEMPOTENCY_CONFLICT"};
}
