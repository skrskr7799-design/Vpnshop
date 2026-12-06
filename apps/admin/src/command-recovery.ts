import { adminError, ApiError } from "./api";

export type CommandReceipt = {
  commandId: string; status: "SUCCEEDED"; targetId: string;
  result: Record<string, unknown>; invitationToken?: string; stageToken?: string;
};
const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const nonempty = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0;

/** A 2xx transport response is not by itself a receipt. Validate the actual
 * existing command protocol before clearing the original idempotency key. */
export function parseCommandReceipt(value: unknown, expectedTarget: string): CommandReceipt {
  if (!record(value) || !nonempty(value.commandId) || value.status !== "SUCCEEDED" ||
      value.targetId !== expectedTarget || !record(value.result) ||
      (value.invitationToken !== undefined && !nonempty(value.invitationToken)) ||
      (value.stageToken !== undefined && !nonempty(value.stageToken))) {
    // No response body or sensitive transient token in this error.
    throw new Error("Invalid command receipt");
  }
  return { commandId:value.commandId, status:"SUCCEEDED", targetId:expectedTarget, result:value.result,
    ...(typeof value.invitationToken==="string" && {invitationToken:value.invitationToken}),
    ...(typeof value.stageToken==="string" && {stageToken:value.stageToken}) };
}

/** Use the existing reviewed rejection allowlist, not HTTP status classes.
 * A later rejection cannot resolve an earlier ambiguous attempt. */
export function commandFailure(error: unknown, sent: boolean, replay: boolean) {
  const presentation = adminError(error, sent ? "command" : "step-up", replay);
  const rejected = sent && !replay && presentation.outcome === "rejected";
  const conflict = rejected && error instanceof ApiError &&
    ["VERSION_CONFLICT","CASE_CHANGED","STALE_REVISION"].includes(error.code);
  return {
    presentation,
    releaseKey: rejected,
    conflict,
    // Retain the original envelope. An idempotency conflict itself cannot be
    // resolved by sending a different command or key.
    retryBlocked: sent && error instanceof ApiError && error.code === "IDEMPOTENCY_CONFLICT",
  };
}

/** Metadata-only lookup, never a domain execution result or a transient token. */
export function parseReconciliation(value:unknown, target:string, operation:string): CommandReceipt | null {
  if (!record(value)) throw new Error("Invalid reconciliation receipt");
  if (value.status==="NOT_CONFIRMED" && Object.keys(value).length===1) return null;
  if (value.status!=="SUCCEEDED" || value.targetId!==target || value.operation!==operation ||
      !nonempty(value.commandId) || Object.keys(value).some(key=>!["status","targetId","operation","commandId"].includes(key)))
    throw new Error("Invalid reconciliation receipt");
  return {status:"SUCCEEDED",targetId:target,commandId:value.commandId,result:{}};
}
