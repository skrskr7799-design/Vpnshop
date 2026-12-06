import type { PanelAccessManagement } from "@vpn/shared";
import { ApiError } from "../../api/ApiError";
import { accountError } from "./errors";
export type AccessReceipt = PanelAccessManagement["actions"][number];
export type AccessKind = AccessReceipt["kind"];
const statuses = ["QUEUED","DISPATCHED","REVIEW","CONFIRMED","CANCELED"];
const validDate = (value:unknown):value is string => typeof value==="string" && Number.isFinite(Date.parse(value));
export function parseAccessReceipt(value:unknown,kind:AccessKind):AccessReceipt {
  if (!value || typeof value!=="object" || Array.isArray(value)) throw new Error("Invalid access receipt");
  const row=value as Record<string,unknown>;
  if (typeof row.id!=="string" || !row.id.trim() || row.kind!==kind || typeof row.status!=="string" ||
      !statuses.includes(row.status) || !validDate(row.createdAt) || !validDate(row.updatedAt))
    throw new Error("Invalid access receipt");
  return {id:row.id,kind,status:row.status as AccessReceipt["status"],createdAt:row.createdAt,updatedAt:row.updatedAt};
}
export function accessFailure(error:unknown,replay:boolean) {
  const presentation=accountError(error,"management",replay);
  return {presentation,release:!replay && presentation.outcome==="rejected",
    blocked:error instanceof ApiError && error.code==="IDEMPOTENCY_CONFLICT"};
}
/** Only the acknowledged action's exact ID/kind can update its observed status. */
export function observeAccessReceipt(receipt:AccessReceipt,history:readonly AccessReceipt[]):AccessReceipt {
  const match=history.find(row=>row.id===receipt.id && row.kind===receipt.kind);
  return match && Date.parse(match.updatedAt)>=Date.parse(receipt.updatedAt) ? match : receipt;
}
export const accessUnresolved=(receipt:AccessReceipt)=>["QUEUED","DISPATCHED","REVIEW"].includes(receipt.status);
