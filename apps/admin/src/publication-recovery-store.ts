import type { ErrorPresentation } from "@vpn/shared/errors/core";
import type { CommandReceipt } from "./command-recovery";
export type CommandBody = Record<string, string | number | boolean | null>;
export type CommandEnvelope = { command: CommandBody; expectedVersion: string; reason?: string; confirmationId?: string };
export type SavedCommand = { targetId: string; key: string; envelope: CommandEnvelope };
export type PublicationEntry =
  | { phase: "sending"; attempt: SavedCommand }
  | { phase: "unknown"; attempt: SavedCommand; error: ErrorPresentation; retryBlocked: boolean }
  | { phase: "acknowledged"; receipt: CommandReceipt; refreshFailed?: true };
export type PublicationSnapshot = ReadonlyMap<string, PublicationEntry>;
export const emptyPublications: PublicationSnapshot = new Map();

/** Only the plan.publish pilot. No browser storage, credentials or transient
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
  claim(attempt: SavedCommand): boolean {
    if (!this.active) return false;
    const current=this.snapshot.get(attempt.targetId);
    if (current?.phase==="sending" || current?.phase==="acknowledged") return false;
    if (current?.phase==="unknown") {
      if (current.retryBlocked || current.attempt.key!==attempt.key) return false;
      // Reuse the stored immutable envelope, not caller-supplied replacement data.
      this.write(attempt.targetId,{phase:"sending",attempt:current.attempt});
    } else {
      // Explicitly restrict the pilot to the known publication payload.
      if (Object.keys(attempt.envelope.command).some(key=>!["name","durationMonths","currency","amountMinor","deviceLimit"].includes(key))) return false;
      const frozen=structuredClone(attempt);
      Object.freeze(frozen.envelope.command); Object.freeze(frozen.envelope); Object.freeze(frozen);
      this.write(attempt.targetId,{phase:"sending",attempt:frozen});
    }
    return true;
  }
  settle(target: string, key: string, outcome: { phase:"unknown"; error:ErrorPresentation; retryBlocked:boolean } | {phase:"rejected"} | {phase:"acknowledged"; receipt:CommandReceipt}) {
    const current=this.snapshot.get(target);
    if (!this.active || current?.phase!=="sending" || current.attempt.key!==key) return;
    if (outcome.phase==="rejected") this.write(target);
    else if (outcome.phase==="unknown") this.write(target,{...outcome,attempt:current.attempt});
    // Only the non-secret receipt metadata is retained after navigation.
    else this.write(target,{phase:"acknowledged",receipt:{commandId:outcome.receipt.commandId,targetId:target,status:"SUCCEEDED",result:{}}});
  }
  markRefreshFailed(target:string, commandId:string) {
    const current=this.snapshot.get(target);
    if (this.active && current?.phase==="acknowledged" && current.receipt.commandId===commandId) this.write(target,{...current,refreshFailed:true});
  }
  dismiss(target: string) {
    if (this.snapshot.get(target)?.phase==="acknowledged") this.write(target);
  }
}
