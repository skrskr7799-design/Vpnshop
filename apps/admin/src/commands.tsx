import { QuickReplies } from "./QuickReplies";
import { ErrorSignal } from "@vpn/ui/error-signal";
import type { ErrorPresentation } from "@vpn/shared/errors/core";
import { StatusView } from "@vpn/ui/status";
import { contextualStatus, commandStatusSource } from "./status-presentation";
import { actionVariant, type ActionImpact, type ExecutionState } from "@vpn/ui/actions";
import { formLifecycle } from "@vpn/ui/forms";
import { useDraftNavigation } from "./draft-navigation";
import { LivingActionButton, LivingActionStatus, FinancialImpact, SecurePanel, SecureConfirmationDialog, Disclosure, Button, Checkbox, CodeDisplay, DialogActions, Feedback, FormField, Input, MessageComposer, PasswordInput, PrecisionInput, Select, Switch, Textarea, type IconName } from "@vpn/ui";
import { adminCommandPolicy } from "@vpn/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ChangeEvent, type ReactNode, type ComponentType } from "react";
import { api } from "./api";
import { commandFailure, parseCommandReceipt, type CommandReceipt } from "./command-recovery";
import { useCan, useSession } from "./session-context";
import { FactComparison, Facts, optionCaption, valueText } from "./views";
import { commandPresentation, commandGlyph, staffLifecycleReview } from "./command-presentation";
import { MoreHorizontalIcon } from "@vpn/ui/atelier";
import { financialPreviewAmount } from "./impact-presentation";
import { usePublicationRecovery } from "./publication-recovery";
import { recoveryOperation, type SavedCommand } from "./publication-recovery-store";

export type Field = {
  name: string; label: string; type?: "number" | "email" | "textarea" | "checkbox" | "password" | "datetime-local";
  precision?: { unit: string; icon?: IconName | ComponentType<{ size?: number }> };
  booleanControl?: "switch"; options?: readonly (string | { value: string; label: string })[]; value?: string | number; required?: boolean; clearable?: boolean; hint?: string; min?: number; max?: number;
};
type Command = Record<string, string | number | boolean | null>;
type Envelope = {
  command: Command; expectedVersion: string; reason?: string; confirmationId?: string;
};
type Preview = Omit<Envelope, "confirmationId"> & { targetId: string };
/** Presentation only: reviewed facts come from the frozen, password-filtered envelope. */
type ActionFormPresentation = {
  className: string; reasonLabel?: string; prepareLabel?: string; confirmationTitle?: string; confirmLabel?: string;
  onChange?: (event: FormEvent<HTMLFormElement>) => void;
  afterReason?: (pending: boolean) => ReactNode;
  review?: (facts: Readonly<{ targetId: string; expectedVersion: string; command: Readonly<Command>; reason?: string; context?: string }>) => ReactNode;
};
export type Result = CommandReceipt;
export function Action({ title, operation, permission, target, version, fields = [], payload = {}, baseline, financialFacts, after, context, inlineReply = false, embedded = false, renderFields, onActivityChange, retainWhileActive = false, priority, triggerLabel, iconOnly = false, submitDisabled = false, readUnavailable = false, formPresentation, triggerPresentation, draftDirty, draftRevisionStale = false, draftReason, onDiscardDraft }: {
  title: string; operation: string; permission: string; target: string | ((body: Command) => string);
  version: string | number; fields?: Field[]; payload?: Command; baseline?: (command: Command) => Record<string, unknown> | undefined; financialFacts?: { amountMinor: unknown; currency: unknown }; after?: (response: Result, command: Command) => unknown; context?: string; inlineReply?: boolean; embedded?: boolean; renderFields?: (pending: boolean) => ReactNode; onActivityChange?: (active: boolean) => void; retainWhileActive?: boolean; priority?: "primary" | "secondary"; triggerLabel?: string; iconOnly?: boolean; submitDisabled?: boolean; readUnavailable?: boolean; formPresentation?: ActionFormPresentation;
  triggerPresentation?: { variant: "group"; description: string };
  /** Optional explicit caller-owned draft evidence. Not a submit/retry guard. */
  draftDirty?: boolean;
  draftRevisionStale?: boolean;
  draftReason?: { value: string; onChange: (value: string) => void };
  onDiscardDraft?: () => void;
}) {
  const allowed = useCan(permission);
  const policy = adminCommandPolicy(operation, payload);
  const optionalReason = !policy.reason && policy.stepUp && (
    operation.startsWith("staff.") && !["staff.create","staff.invite","staff.self.password.change"].includes(operation) ||
    ["user.password.set","user.sessions.revoke","user.session.revoke","user.passkey.revoke","user.passkeys.revoke"].includes(operation));
  const presentation = commandPresentation(operation, payload);
  // FE-01 pilot: only the embedded ordinary segment creation form.
  const segmentMorph = embedded && operation === "segment.create" && !policy.stepUp && !presentation.danger;
  const segmentEditRevision = useRef(0);
  const segmentPreparedRevision = useRef<number | null>(null);
  const [segmentSaved, setSegmentSaved] = useState(false);
  const lifecycle = staffLifecycleReview(operation);
  // Group opens a protected form; never neutralize an immediate execution or icon-only action.
  const groupTrigger = policy.stepUp && !iconOnly ? triggerPresentation : undefined;
  const needsCode = useSession()?.security?.requiresTotp ?? true;
  const cache = useQueryClient();
  const [localPreview, setPreview] = useState<Preview>();
  const tracked=recoveryOperation(operation,payload,Boolean(after));
  const {store:scopeStore,entry:targetEntry}=usePublicationRecovery(allowed && operation.startsWith("plan.") && typeof target==="string" ? target : undefined);
  const store=tracked ? scopeStore : null;
  const entry=tracked && targetEntry?.operation===tracked ? targetEntry : undefined;
  const blockedByOther=Boolean(scopeStore && typeof target==="string" && scopeStore.blocks(target,tracked));
  const isBlocked=()=>Boolean(scopeStore && typeof target==="string" && (!scopeStore.isActive() || scopeStore.blocks(target,tracked)));
  const retained=entry && entry.phase!=="acknowledged" ? entry.attempt : undefined;
  const preview=retained ? {targetId:retained.targetId,command:retained.envelope.command,expectedVersion:retained.envelope.expectedVersion,reason:retained.envelope.reason} : localPreview;
  const [review, setReview] = useState<{ prior?: Record<string, unknown>; context?: string; amount?: string | null }>();
  const [previewOpen, setPreviewOpen] = useState(false);
  const [localResult, setResult] = useState<Result>();
  const result=localResult ?? (entry?.phase==="acknowledged" ? entry.receipt : undefined);
  const [localError, setError] = useState<ErrorPresentation | null>(null);
  const error=localError ?? (entry?.phase==="unknown" ? entry.error : null);
  const [conflict, setConflict] = useState(false);
  const [localRetryBlocked, setRetryBlocked] = useState(false);
  const retryBlocked=localRetryBlocked || entry?.phase==="unknown" && entry.retryBlocked;
  const [localPending, setPending] = useState(false);
  const pending=localPending || entry?.phase==="sending";
  const [replyDraft, setReplyDraft] = useState("");
  const sending = useRef(false);
  const saved = useRef<SavedCommand | null>(null);
  const mounted=useRef(false);
  const readUnavailableRef=useRef(readUnavailable);
  const draftRevisionStaleRef=useRef(draftRevisionStale);
  useLayoutEffect(()=>{readUnavailableRef.current=readUnavailable; draftRevisionStaleRef.current=draftRevisionStale;},[readUnavailable,draftRevisionStale]);
  useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false;};},[]);
  const getSaved=()=>{
    if (!store || typeof target!=="string") return saved.current;
    const current=store.getSnapshot().get(target);
    return current && current.operation===tracked && current.phase!=="acknowledged" ? current.attempt : null;
  };
  const outstanding=Boolean(retained || saved.current);
  // Only an actual session-scoped retained attempt covers this editor's
  // submitted values. Other dirty forms still protect navigation.
  useDraftNavigation(allowed && Boolean(draftDirty && onDiscardDraft) && !retained, onDiscardDraft);
  // An in-flight first segment submission still owns the frozen envelope in
  // saved.current. Keep its original form mounted until that attempt settles.
  // A retained unknown result or replay must continue through recovery instead.
  const segmentSubmitting = segmentMorph && pending && segmentPreparedRevision.current !== null;
  const active = pending || previewOpen || outstanding;
  useEffect(() => { onActivityChange?.(active); }, [active, onActivityChange]);
  useEffect(() => () => onActivityChange?.(false), [onActivityChange]);
  useEffect(()=>{
    if (entry?.phase==="acknowledged") { setPreviewOpen(false); setPreview(undefined); setReview(undefined); setError(null); setRetryBlocked(false); setConflict(false); }
  },[entry?.phase]);
  if (!allowed) return null;
  function prepare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current || getSaved() || isBlocked() || readUnavailableRef.current) return;
    if (submitDisabled || draftRevisionStaleRef.current || (segmentMorph && segmentSaved)) return;
    if (store && typeof target==="string") store.dismiss(target);
    const values = new FormData(event.currentTarget);
    const command = { ...payload };
    for (const field of fields) {
      const raw = String(values.get(field.name) ?? "");
      const value = field.type === "password" ? raw : raw.trim();
      if (field.type === "checkbox") command[field.name] = values.has(field.name);
      else if (value) command[field.name] = field.type === "number" ? Number(value) : field.type === "datetime-local" ? new Date(value).toISOString() : value;
      else if (field.clearable) command[field.name] = null;
    }
    for (const field of fields.filter(field => field.type === "password")) {
      const control = event.currentTarget.elements.namedItem(field.name);
      if (control instanceof HTMLInputElement) control.value = "";
    }
    if (inlineReply && !command.publicReply) {
      setError({ kind: "validation", tone: "attention", recovery: "correct-input", outcome: "not-applicable", title: "Проверьте данные", description: "Введите текст ответа." });
      return;
    }
    if (operation === "staff.self.password.change" && command.newPassword !== command.confirmation) {
      setError({ kind: "validation", tone: "attention", recovery: "correct-input", outcome: "not-applicable", title: "Проверьте пароль", description: "Новые пароли не совпадают." });
      return;
    }
    const prepared = { targetId: typeof target === "function" ? target(command) : target,
      command, expectedVersion: String(version), ...((policy.reason || optionalReason && String(values.get("reason") ?? "").trim()) && { reason: String(values.get("reason") ?? "").trim() }) };
    // Freeze display facts together with the already immutable command envelope. Never send review metadata.
    const before = policy.stepUp ? baseline?.(command) : undefined;
    const safeBefore = before && Object.fromEntries(Object.entries(before).filter(([key]) => !fields.some(field=>field.name===key && field.type==="password")));
    setReview(policy.stepUp ? { prior:safeBefore ? structuredClone(safeBefore) : undefined, context,
      amount:operation==="refund.request" ? financialPreviewAmount(command.amountMinor,command.currency) :
        operation==="refund.approve" ? financialPreviewAmount(financialFacts?.amountMinor,financialFacts?.currency) : undefined } : undefined);
    if (segmentMorph) {
      segmentPreparedRevision.current = segmentEditRevision.current;
      setSegmentSaved(false);
    }
    setPreview(prepared);
    setResult(undefined);
    setError(null);
    setConflict(false);
    setRetryBlocked(false);
    if (policy.stepUp) setPreviewOpen(true);
    else void execute(prepared);
  }
  async function execute(prepared = preview, event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (!prepared || sending.current || retryBlocked || isBlocked() || (readUnavailableRef.current && !getSaved())) return;
    // Revision drift blocks new attempts, never an immutable stored replay.
    if (draftRevisionStaleRef.current && !getSaved()) return;
    if (store && typeof target==="string" && store.getSnapshot().get(target)?.phase==="sending") return;
    sending.current = true;
    setPending(true);
    setError(null);
    let attempt=getSaved();
    const replay = attempt !== null;
    let sent = false;
    let acknowledged = false;
    let receiptId: string | undefined;
    try {
      if (!attempt) {
        const { targetId, ...envelope } = prepared;
        if (policy.stepUp) {
          if (!event) return;
          const values = new FormData(event.currentTarget);
          const { confirmationId } = await api<{ confirmationId: string }>("/auth/step-up", {
            method: "POST", body: { ...prepared, operation, permission, password: values.get("password"), ...(needsCode && { code: values.get("code") }) },
          });
          if (readUnavailableRef.current || !mounted.current || (scopeStore && isBlocked())) return;
          if (draftRevisionStaleRef.current) return;
          attempt = { targetId, key: crypto.randomUUID(), envelope: { ...envelope, confirmationId } };
        } else {
          attempt = { targetId, key: crypto.randomUUID(), envelope };
        }
      }
      if (isBlocked()) return;
      if (store && tracked) {
        if (!store.claim(attempt,tracked)) return;
        const claimed=store.getSnapshot().get(attempt.targetId);
        if (claimed?.phase!=="sending" || claimed.operation!==tracked) return;
        attempt=claimed.attempt;
      } else saved.current=attempt;
      const { targetId, key, envelope } = attempt;
      sent = true;
      const response = parseCommandReceipt(await api<unknown>(`/commands/${operation}/${encodeURIComponent(targetId)}`, {
        method: "POST", key, body: envelope,
      }), targetId);
      acknowledged = true;
      receiptId=response.commandId;
      if (store && tracked) {
        store.settle(targetId,key,tracked,{phase:"acknowledged",receipt:response});
        if (!store.isActive()) return;
      }
      saved.current = null;
      setPreview(undefined);
      setReview(undefined);
      setPreviewOpen(false);
      setResult(response);
      // Clear only the submitted, non-secret reason; do not claim the terms
      // are verified or overwrite a newer caller draft.
      if (draftReason && draftReason.value.trim() === (envelope.reason ?? "")) draftReason.onChange("");
      if (inlineReply && response.result.replied === true) setReplyDraft("");
      // The committed receipt remains authoritative even if refreshing the UI fails.
      // Still deliver the one-time response to the existing caller exactly once.
      try { await cache.invalidateQueries({ queryKey: ["admin"] }, { throwOnError: true }); }
      finally { await after?.(response, envelope.command); }
      // Only a committed, domain-specific segment receipt and successful refresh
      // for the unchanged submitted draft can produce the verified affordance.
      if (segmentMorph && !replay && mounted.current &&
          segmentPreparedRevision.current === segmentEditRevision.current &&
          typeof response.result.id === "string" && response.result.id.trim().length > 0 &&
          typeof response.result.revision === "number" && Number.isSafeInteger(response.result.revision) && response.result.revision >= 1) {
        setSegmentSaved(true);
      }
    } catch (cause) {
      if (acknowledged) {
        if (store && attempt && receiptId) store.markRefreshFailed(attempt.targetId,receiptId);
        setError({ kind: "availability", tone: "attention", recovery: "refresh", outcome: "not-applicable",
          title: "Команда подтверждена", description: "Не удалось обновить данные после выполнения. Обновите объект, не создавая новую команду." });
      } else {
        const failure = commandFailure(cause, sent, replay);
        if (store && tracked && sent && attempt) store.settle(attempt.targetId,attempt.key,tracked,failure.releaseKey ? {phase:"rejected"} : {phase:"unknown",error:failure.presentation,retryBlocked:failure.retryBlocked});
        if (failure.releaseKey) saved.current = null;
        setConflict(failure.conflict);
        setRetryBlocked(failure.retryBlocked);
        setError(failure.presentation);
      }
    } finally {
      segmentPreparedRevision.current = null;
      sending.current = false;
      setPending(false);
    }
  }
  function closePreview() {
    setPreviewOpen(false);
    if (getSaved()) return;
    setPreview(undefined);
      setReview(undefined);
    setConflict(false);
    setRetryBlocked(false);
    setError(null);
  }
  const prior = review?.prior;
  // Visual severity follows the reviewed payload, not whether step-up is required.
  const reviewedPresentation = commandPresentation(operation, preview?.command ?? payload);
  const confirmationImpact: ActionImpact = reviewedPresentation.danger ? "critical" :
    reviewedPresentation.impact ?? (operation === "refund.request" || operation === "refund.approve" ? "attention" : "ordinary");
  const visibleCommand = preview ? Object.fromEntries(Object.entries(preview.command).filter(([key]) => !fields.some(field => field.name === key && field.type === "password"))) : {};
  const waiting = result?.result.status === "WAITING_EXTERNAL" || result?.result.state === "WAITING_EXTERNAL";
  // Reuse existing command evidence. A retained receipt is acknowledgement,
  // never proof that current editor fields were saved or that a refresh succeeded.
  const execution: ExecutionState = pending ? {phase:"working"} :
    outstanding || error?.outcome === "unknown" ? {phase:"unknown"} :
    conflict ? {phase:"conflict"} :
    result ? {phase:waiting ? "external-waiting" : "acknowledged",
      ...(error || entry?.phase === "acknowledged" && entry.refreshFailed ? {refresh:"failed" as const} : {})} :
    draftRevisionStale ? {phase:"conflict"} :
    error?.outcome === "rejected" ? {phase:"rejected"} :
    error ? {phase:"preflight-failed"} : {phase:"ready"};
  const formAttributes = draftDirty === undefined ? {} : {
    ...formLifecycle({dirty:draftDirty, reviewing:previewOpen, unavailable:readUnavailable || blockedByOther, execution}),
    "data-form-revision-conflict": draftRevisionStale || undefined,
  };
  const resultSource = commandStatusSource(operation);
  const resultStatus = result && contextualStatus(resultSource, result.result.status != null ? "status" : "state", result.result.status ?? result.result.state);
  const content = <>
    {result && <section className="admin-command-result">
      {waiting ? <LivingActionStatus state={{phase:"external-waiting"}} appearance="bare" /> : <Feedback tone="info">{(operation === "support.reply" || operation === "support.action") && result.result.replied === true
          ? "Ответ отправлен" : operation === "support.action" && typeof result.result.after === "string" ? "Обращение обновлено" : operation === "plan.create" && typeof result.result.id === "string" ? "Тариф создан" : "Результат получен"}</Feedback>}
      {!waiting && (result.result.status != null || result.result.state != null) &&
        <p className="admin-meta">Состояние: {resultStatus ? <StatusView presentation={resultStatus} /> : valueText(result.result.status ?? result.result.state)}</p>}
      {result.invitationToken && <p>Одноразовый код для защищённой передачи <CodeDisplay>{result.invitationToken}</CodeDisplay></p>}
      <Disclosure label="Подробности операции" icon={MoreHorizontalIcon}>
        <Facts data={{ commandId: result.commandId }} />
        <Facts statusSource={resultSource} data={result.result} keys={Object.keys(result.result).filter(key => key !== "outcomes")} />
      </Disclosure>
    </section>}
    {!previewOpen && error && <ErrorSignal presentation={error} appearance="edge" />}
    {blockedByOther ? <p className="admin-meta">Сначала проверьте результат другой операции с этим тарифом.</p> : !previewOpen && outstanding && !segmentSubmitting ? <div className="mz-actions">
      <p className="admin-meta">Сервер пока не подтвердил исход команды.</p>
      {retained && !policy.stepUp && <Facts data={{...retained.envelope.command,expectedVersion:retained.envelope.expectedVersion}} />}
      {retryBlocked && <p className="admin-meta">Обнаружено несовпадение ключа запроса. Проверьте журнал действий; новый запрос не создаётся.</p>}
      <LivingActionButton variant="secondary" working={pending} disabled={retryBlocked && !policy.stepUp} onClick={() => policy.stepUp ? setPreviewOpen(true) : void execute()}
        label={policy.stepUp ? "Вернуться к попытке" : "Повторить тот же запрос"}/>
    </div> : <form onSubmit={prepare} className={formPresentation?.className} onChange={segmentMorph ? event => {
      segmentEditRevision.current++;
      setSegmentSaved(false);
      formPresentation?.onChange?.(event);
    } : formPresentation?.onChange}>
      {lifecycle && <p className="admin-meta">{lifecycle.description}</p>}
      {inlineReply && <><QuickReplies value={replyDraft} onChange={setReplyDraft} disabled={pending || readUnavailable}/>
        <MessageComposer name="publicReply" value={replyDraft} onChange={setReplyDraft}
        label="Ответ клиенту" hint="Сообщение увидит клиент." sendLabel={title} pending={pending} /></>}
      {renderFields ? renderFields(pending) : fields.filter(field => !inlineReply || field.name !== "publicReply").map(field => field.type === "checkbox" ? (field.booleanControl === "switch"
        ? <Switch key={field.name} name={field.name} defaultChecked={field.value === "true"}>{field.label}</Switch>
        : <Checkbox key={field.name} name={field.name} defaultChecked={field.value === "true"}>{field.label}</Checkbox>) : <FormField key={field.name} label={field.label} hint={field.hint}>
        {control => field.options ? <Select {...control} name={field.name} defaultValue={field.value}>{field.required === false && <option value="">—</option>}
          {field.options.map(option => typeof option === "string" ? <option key={option} value={option}>{optionCaption(option)}</option> :
            <option key={option.value} value={option.value}>{option.label}</option>)}</Select>
          : field.type === "textarea" ? <Textarea {...control} name={field.name} rows={3} maxLength={2000} required={field.required ?? true} />
          : field.type === "password" ? <PasswordInput {...control} name={field.name} minLength={12} maxLength={128} autoComplete="new-password" required={field.required ?? true} />
          : field.type === "number" && field.precision ? <PrecisionInput {...control} name={field.name} type="number" unit={field.precision.unit} leadingIcon={field.precision.icon} defaultValue={field.value} min={field.min} max={field.max} required={field.required ?? true} />
          : <Input {...control} name={field.name} type={field.type ?? "text"} defaultValue={field.value} min={field.min} max={field.max} required={field.required ?? true} />}
      </FormField>)}
      {fields.some(field => field.name === "temporaryPassword") && <Button type="button" variant="secondary" onClick={event => {
        const input = event.currentTarget.form?.elements.namedItem("temporaryPassword");
        if (input instanceof HTMLInputElement) {
          const bytes = crypto.getRandomValues(new Uint8Array(18));
          input.value = btoa(String.fromCharCode(...bytes));
          input.focus();
          input.select();
        }
      }}>Сгенерировать временный пароль</Button>}
      {(policy.reason || optionalReason) && <FormField label={formPresentation?.reasonLabel ?? (policy.reason ? "Причина изменения" : "Причина изменения (необязательно)")} hint="Укажите причину для журнала действий.">{control =>
        <Textarea {...control} name="reason" minLength={5} maxLength={500} rows={2} required={policy.reason}
          {...(draftReason ? {value:draftReason.value, disabled:pending, onChange:(event: ChangeEvent<HTMLTextAreaElement>) => draftReason.onChange(event.target.value)} : {})} />}</FormField>}
      {formPresentation?.afterReason?.(pending)}
      {readUnavailable && <p className="admin-meta" role="status">Обновите сведения перед новой операцией.</p>}
      {!inlineReply && <LivingActionButton disabled={readUnavailable || submitDisabled || draftRevisionStale} type="submit" variant={presentation.danger && !policy.stepUp ? "danger" : "secondary"} working={pending} morph={segmentMorph} completion={segmentMorph && segmentSaved && !error ? {phase:"verified"} : undefined}
        verifiedLabel="Сохранено" label={policy.stepUp ? formPresentation?.prepareLabel ?? "Проверить изменения" : title}/>}
    </form>}
    <SecureConfirmationDialog open={previewOpen} onClose={closePreview} title={formPresentation?.confirmationTitle ?? title} busy={pending} className={["command-confirm", formPresentation && formPresentation.className + "-confirm"].filter(Boolean).join(" ")}
      headerIcon={commandGlyph(operation, preview?.command ?? payload)} impact={confirmationImpact}>
      {preview && <>
        <section className="mz-secure-review" aria-label="Проверка изменений">
          {formPresentation?.review ? formPresentation.review({ targetId: preview.targetId, expectedVersion: preview.expectedVersion, command: visibleCommand, reason: preview.reason, context: review?.context }) : <>
          <div className="mz-secure-target"><p>Объект <CodeDisplay>{review?.context ?? preview.targetId}</CodeDisplay> · версия {preview.expectedVersion}</p></div>
        {(operation==="refund.request" || operation==="refund.approve") && <FinancialImpact
          label={operation==="refund.request"?"Сумма намерения возврата":"Сумма одобрения возврата"}
          amount={review?.amount ?? null} context={operation==="refund.request"?"Ожидает отдельного одобрения":"Резервирование суммы"}>
          {operation==="refund.request"?"Будет создано намерение возврата, требующее одобрения другим сотрудником.":"Одобрение резервирует сумму, но не означает возврат средств клиенту."}
          {" "}Исполнение платёжным провайдером закрыто до приёмки интеграции.
        </FinancialImpact>}
        {operation === "plan.publish" && !prior && <p className="admin-meta">Актуальные условия для сравнения не подтверждены.</p>}
        {lifecycle ? <section aria-label="Результат операции">
          <h3>После операции</h3>
          <Facts data={{status:lifecycle.next, ...(preview.reason && {reason:preview.reason})}} statusSource="/staff" fieldLabels={{status:"Состояние сотрудника"}}/>
          <p className="admin-meta">{lifecycle.description}</p>
          <p className="admin-meta">Действующие приглашения, выданные сотрудником, и незавершённые связанные заявки на сброс TOTP будут закрыты. Назначение сотрудника на открытые обращения будет снято.</p>
        </section> : prior ? <><FactComparison prior={prior} next={visibleCommand} appearance={operation==="plan.publish"?"delta":"table"} />
          {preview.reason && <Facts data={{ reason: preview.reason }} />}</> :
          <section><h3>Изменения</h3><Facts data={{ ...visibleCommand, ...(preview.reason && { reason: preview.reason }) }} fieldLabels={Object.fromEntries(fields.map(field => [field.name, field.label]))} optionLabels={Object.fromEntries(fields.filter(field => field.options).map(field => [field.name, Object.fromEntries(field.options!.map(option => typeof option === "string" ? [option, optionCaption(option)] : [option.value, option.label]))]))} /></section>}
          </>}
        </section>
        {error && <ErrorSignal presentation={error} appearance="edge" />}
        {blockedByOther ? <p className="admin-meta">Сначала проверьте результат другой операции с этим тарифом.</p> : conflict ? <Button variant="secondary" onClick={() => { closePreview(); void cache.invalidateQueries({ queryKey: ["admin"] }); }}>Обновить объект</Button>
          : outstanding ? <>
            {retryBlocked && <p className="admin-meta">Обнаружено несовпадение ключа запроса. Проверьте журнал действий; новый запрос не создаётся.</p>}
            <LivingActionButton working={pending} disabled={retryBlocked} onClick={() => void execute()} label="Повторить тот же запрос"/>
          </>
          : <form onSubmit={event => void execute(preview, event)}>
            <SecurePanel>
              <label>Служебный пароль<PasswordInput name="password" autoComplete="current-password" required /></label>
              {needsCode && <label>Свежий код TOTP<Input name="code" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" required /></label>}
            </SecurePanel>
            <DialogActions>
              <Button variant="secondary" disabled={pending} onClick={closePreview}>Отмена</Button>
              {readUnavailable && <p className="admin-meta" role="status">Обновите сведения перед новой операцией.</p>}
              {draftRevisionStale && <p className="admin-meta" role="status">Ревизия изменилась. Вернитесь к редактору и загрузите актуальные условия.</p>}
              <LivingActionButton disabled={readUnavailable || draftRevisionStale} variant={actionVariant("primary", confirmationImpact)}
                 icon={confirmationImpact !== "ordinary" ? commandGlyph(operation, preview.command) : undefined}
                 type="submit" working={pending} label={formPresentation?.confirmLabel ?? "Подтвердить и выполнить"} />
            </DialogActions>
          </form>}
      </>}
    </SecureConfirmationDialog>
  </>;
  return inlineReply ? <section className="command admin-support-composer" aria-label="Ответ клиенту">{content}</section> : embedded ? <section className="command mz-command-embedded" aria-label={title}>{content}</section> :
    <Disclosure className="command" {...formAttributes} variant={groupTrigger?.variant ?? "action"} label={title} {...presentation}
      danger={groupTrigger ? false : presentation.danger} impact={groupTrigger ? undefined : presentation.impact} description={groupTrigger?.description}
      icon={commandGlyph(operation, payload)} priority={groupTrigger ? undefined : priority} triggerLabel={triggerLabel} iconOnly={iconOnly} open={entry ? true : undefined} lockedOpen={retainWhileActive && active} onToggle={event => { if (!event.currentTarget.open) {
      for (const input of event.currentTarget.querySelectorAll<HTMLInputElement>('input[autocomplete="new-password"]')) input.value = "";
      setResult(undefined); if (store && typeof target==="string" && store.getSnapshot().get(target)?.operation===tracked) store.dismiss(target); } }}>{content}</Disclosure>;
}
