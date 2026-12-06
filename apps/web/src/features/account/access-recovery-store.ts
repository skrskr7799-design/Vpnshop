import type { ErrorPresentation } from "@vpn/shared/errors/core";
import { accessUnresolved, observeAccessReceipt, type AccessKind, type AccessReceipt } from "./access-execution";

export type AccessTarget = Readonly<{kind:AccessKind;label:string;selector?:string;key:string}>;
type Attempt = {phase:"sending";target:AccessTarget} | {phase:"unknown";target:AccessTarget;error:ErrorPresentation;retryBlocked:boolean};
type Snapshot = Readonly<{attempt?:Attempt;receipt?:AccessReceipt;refreshFailed?:boolean;refreshing?:boolean}>;
const empty:Snapshot={};

/** A single customer access attempt, held in memory for one authenticated shell. */
export class AccessRecoveryStore {
  private state:Snapshot=empty;
  private listeners=new Set<()=>void>();
  private active=false;
  getSnapshot=()=>this.state;
  subscribe=(listener:()=>void)=>{this.listeners.add(listener);return ()=>{this.listeners.delete(listener);};};
  isActive=()=>this.active;
  activate(){this.active=true;}
  close(){this.active=false;this.write(empty);}
  private write(next:Snapshot){this.state=next;for(const listener of this.listeners)listener();}
  claim(target:AccessTarget):Extract<Attempt,{phase:"sending"}>|undefined {
    const {attempt,receipt,refreshing,refreshFailed}=this.state;
    if(!this.active || refreshing || refreshFailed || attempt?.phase==="sending" ||
      attempt?.phase==="unknown" && (attempt.retryBlocked || attempt.target.key!==target.key) ||
      !attempt && receipt && accessUnresolved(receipt)) return;
    const claim={phase:"sending" as const,target:attempt?.target ?? Object.freeze({...target})};
    this.write({...this.state,attempt:claim});return claim;
  }
  fail(claim:Extract<Attempt,{phase:"sending"}>,failure:{presentation:ErrorPresentation;release:boolean;blocked:boolean}){
    if(!this.active || this.state.attempt!==claim)return;
    this.write({...this.state,attempt:failure.release?undefined:{phase:"unknown",target:claim.target,error:failure.presentation,retryBlocked:failure.blocked}});
  }
  acknowledge(claim:Extract<Attempt,{phase:"sending"}>,receipt:AccessReceipt):boolean {
    if(!this.active || this.state.attempt!==claim || receipt.kind!==claim.target.kind)return false;
    this.write({receipt,refreshing:true});return true;
  }
  observe(history:readonly AccessReceipt[]){
    const receipt=this.state.receipt;
    if(!this.active || !receipt)return;
    const observed=observeAccessReceipt(receipt,history);
    if(observed!==receipt && (observed.status!==receipt.status || observed.updatedAt!==receipt.updatedAt)) this.write({...this.state,receipt:observed});
  }
  beginRefresh(id:string):boolean {
    if(!this.active || this.state.receipt?.id!==id || this.state.refreshing)return false;
    this.write({...this.state,refreshing:true});return true;
  }
  finishRefresh(id:string,failed:boolean){
    if(this.active && this.state.receipt?.id===id && this.state.refreshing)this.write({...this.state,refreshing:false,refreshFailed:failed});
  }
}
