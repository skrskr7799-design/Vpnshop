import type { ErrorPresentation } from "@vpn/shared/errors/core";
import type { CommandReceipt } from "./command-recovery";
export type CommandBody = Record<string, string | number | boolean | null>;
export type CommandEnvelope = { command: CommandBody; expectedVersion: string; reason?: string; confirmationId?: string };
export type SavedCommand = { targetId: string; key: string; envelope: CommandEnvelope };
export type RecoveryOperation = "plan.publish" | "plan.update" | "plan.schedule";
export function recoveryOperation(operation:string, payload:CommandBody, hasAfter:boolean): RecoveryOperation | undefined {
  if (hasAfter) return undefined;
  if (operation==="plan.publish" || operation==="plan.schedule") return operation;
  if (operation==="plan.update" && !Object.hasOwn(payload,"isActive")) return operation;
}
const publicationFields=["name","durationMonths","currency","amountMinor","deviceLimit"];
const allowedFields: Record<RecoveryOperation,readonly string[]>={"plan.publish":publicationFields,"plan.schedule":[...publicationFields,"dueAt"],"plan.update":["name","deviceLimit"]};
export type PublicationEntry =
  | { operation: RecoveryOperation; phase: "sending"; attempt: SavedCommand }
  | { operation: RecoveryOperation; phase: "unknown"; attempt: SavedCommand; error: ErrorPresentation; retryBlocked: boolean }
  | { operation: RecoveryOperation; phase: "acknowledged"; receipt: CommandReceipt; refreshFailed?: true };
export type PublicationSnapshot = ReadonlyMap<string, PublicationEntry>;
export const emptyPublications: PublicationSnapshot = new Map();

/** Reviewed tariff commands only. No browser storage, credentials or transient
 * outputs. A store belongs to one mounted principal/session boundary. */
export class PublicationRecoveryStore {
  private snapshot: PublicationSnapshot = emptyPublications;
  private listeners = new Set<() => void>();
  private active = true;
  getSnapshot = () => this.snapshot;
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  isActive = () => this.active;
  activate() { this.active = true; }
  close() { this.active = false; this.snapshot = emptyPublications; this.emit(); }
  private emit() { for (const listener of this.listeners) listener(); }
  private write(target: string, entry?: PublicationEntry) {
    const next = new Map(this.snapshot);
    if (entry) next.set(target,entry); else next.delete(target);
    this.snapshot=next; this.emit();
  }
  /** Claim before send. A concurrent mount cannot claim an in-flight attempt. */
  claim(attempt: SavedCommand, operation: RecoveryOperation): boolean {
    if (!this.active || !Object.hasOwn(allowedFields,operation)) return false;
    const current=this.snapshot.get(attempt.targetId);
    if (current?.phase==="sending" || current?.phase==="acknowledged") return false;
    if (current?.phase==="unknown") {
      if (current.operation!==operation || current.retryBlocked || current.attempt.key!==attempt.key) return false;
      // Reuse the stored immutable envelope, not caller-supplied replacement data.
      this.write(attempt.targetId,{operation,phase:"sending",attempt:current.attempt});
    } else {
      // Explicitly restrict the pilot to the known publication payload.
      if (Object.keys(attempt.envelope.command).some(key=>!allowedFields[operation].includes(key))) return false;
      const frozen=structuredClone(attempt);
      Object.freeze(frozen.envelope.command); Object.freeze(frozen.envelope); Object.freeze(frozen);
      this.write(attempt.targetId,{operation,phase:"sending",attempt:frozen});
    }
    return true;
  }
  settle(target: string, key: string, operation: RecoveryOperation, outcome: { phase:"unknown"; error:ErrorPresentation; retryBlocked:boolean } | {phase:"rejected"} | {phase:"acknowledged"; receipt:CommandReceipt}) {
    const current=this.snapshot.get(target);
    if (!this.active || current?.phase!=="sending" || current.operation!==operation || current.attempt.key!==key) return;
    if (outcome.phase==="rejected") this.write(target);
    else if (outcome.phase==="unknown") this.write(target,{...outcome,operation,attempt:current.attempt});
    // Only the non-secret receipt metadata is retained after navigation.
    else this.write(target,{operation,phase:"acknowledged",receipt:{commandId:outcome.receipt.commandId,targetId:target,status:"SUCCEEDED",result:{}}});
  }
  /** A matching read can resolve an unknown, even if replay is blocked.
   * Ignore stale checks after disposal, a different operation/key, or a new send. */
  confirmLookup(target:string, key:string, operation:RecoveryOperation, receipt:CommandReceipt): boolean {
    const current=this.snapshot.get(target);
    if (!this.active || current?.phase!=="unknown" || current.operation!==operation ||
      current.attempt.key!==key || receipt.targetId!==target || receipt.status!=="SUCCEEDED") return false;
    this.write(target,{operation,phase:"acknowledged",receipt:{commandId:receipt.commandId,targetId:target,status:"SUCCEEDED",result:{}}});
    return true;
  }
  markRefreshFailed(target:string, commandId:string) {
    const current=this.snapshot.get(target);
    if (this.active && current?.phase==="acknowledged" && current.receipt.commandId===commandId) this.write(target,{...current,refreshFailed:true});
  }
  /** Other tariff forms must not start while this target has an unresolved command. */
  blocks(target:string, operation?:RecoveryOperation) {
    const entry=this.snapshot.get(target);
    return Boolean(entry && entry.phase!=="acknowledged" && entry.operation!==operation);
  }
  dismiss(target: string) {
    if (this.snapshot.get(target)?.phase==="acknowledged") this.write(target);
  }
}
