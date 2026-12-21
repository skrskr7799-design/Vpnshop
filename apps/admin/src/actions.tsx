import { EditIcon, RefreshIcon, MonitorIcon, CalendarMinusIcon, KeyIcon, ArrowRightIcon, UserPlusIcon, UsersIcon, AlertTriangleIcon, UserIcon, KeyRoundIcon, ShieldIcon, ClockIcon, CheckIcon, MoreHorizontalIcon, SessionIcon, HistoryIcon, FingerprintIcon, LogListIcon } from "@vpn/ui/atelier";
import { DeviceRecord, RecordCard, RecordList, RecordFacts, deviceRecordIcon, shortReference } from "@vpn/ui/records";
import "@vpn/ui/records/style.css";
import { adminTime, adminNumber } from "./format-presentation";
import { StatusView } from "@vpn/ui/status";
import { lookupStatus } from "@vpn/ui/status/core";
import { offerPublication } from "@vpn/ui/status/registry/offers";
import { refundApprovalStatus } from "@vpn/ui/status/registry/payments";
import { financialPreviewAmount } from "./impact-presentation";
import { panelAccessStatus } from "@vpn/ui/status/registry/access";
import { permissionPresentation } from "./status-presentation";
import { MZT_RESERVED_NAMES } from "@vpn/shared";
import { publicationComparison, offerCurrencies, offerCurrency, offerDuration, offerDurations, offerMajorInput, offerMinorInput, publicationGroups, type OfferCurrency } from "./operational-presentation";
import { useEffect, useMemo, useState, type ComponentType } from "react";
import { draftRevisionConflict, formDraftChanged } from "@vpn/ui/forms";
import { offerDisplay } from "@vpn/shared/offer-display";
import { OfferCard } from "@vpn/ui/offers";
import "@vpn/ui/offers/style.css";
import type { OwnerDevices, PanelAccessManagement } from "@vpn/shared";
import { ActionPortal, ActionRail, Button, ConfirmDialog, DataListCount, Checkbox, Feedback, CodeDisplay, Disclosure, FormField, Input, PrecisionInput, Select, Tabs, type CommandDockItem } from "@vpn/ui";
import { createDraftPlanCode } from "./plan-code";
import { describeWarningSeconds } from "./operations-presentation";
import { Link } from "react-router";
import { Action } from "./commands";
import { usePublicationRecovery } from "./publication-recovery";
import { useCan, useSession } from "./session-context";
import { Facts, RequestState, Table, useAdmin, type Page, type Row } from "./views";
import { ReadListToolbar, readDenied } from "./ReadListToolbar";
import { EmptyState as SemanticEmptyState } from "@vpn/ui/empty";

type CreateActionOptions = { embedded?: boolean; onActivityChange?: (active: boolean) => void };
export function PlanCreate(options: CreateActionOptions = {}) {
  const allowed = useCan("plans:write");
  const [automaticCode, setAutomaticCode] = useState(() => allowed ? createDraftPlanCode(crypto.randomUUID()) : "");
  const [manual, setManual] = useState(false);
  const [manualCode, setManualCode] = useState("");
  const [name, setName] = useState("");
  const [limit, setLimit] = useState("5");
  if (!allowed) return null;
  return <Action {...options} retainWhileActive title="Создать тариф" operation="plan.create" permission="plans:write" version={0}
    target={body => String(body.code)} fields={[
      { name: "name", label: "Название" },
      { name: "deviceLimit", label: "Лимит устройств", type: "number" },
      { name: "code", label: "Код" },
    ]} after={() => {
      setAutomaticCode(createDraftPlanCode(crypto.randomUUID()));
      setManual(false); setManualCode(""); setName(""); setLimit("5");
    }} renderFields={pending => <div className="admin-plan-draft">
      <FormField label="Название тарифа">{control =>
        <Input {...control} name="name" value={name} onChange={event => setName(event.target.value)}
          maxLength={80} required disabled={pending} placeholder="Например, MZT Standard" />}</FormField>
      <FormField label="Лимит устройств" hint="От 1 до 100 устройств.">{control =>
        <PrecisionInput {...control} name="deviceLimit" type="number" unit="шт." leadingIcon={MonitorIcon} min={1} max={100} step={1} value={limit}
          onChange={event => setLimit(event.target.value)} required disabled={pending} />}</FormField>
      <p className="admin-meta">После создания добавьте и опубликуйте предложение с ценой и сроком.</p>
      <div className="admin-plan-code">
        <p className="admin-meta">Код тарифа неизменяем после создания.</p>
        {manual ? <>
          <FormField label="Код тарифа" hint="2–31 символ: строчная латиница, цифры и дефисы; первый символ — буква или цифра.">{control =>
            <Input {...control} name="code" value={manualCode} onChange={event => setManualCode(event.target.value)}
              pattern={"[a-z0-9][a-z0-9\\-]{1,30}"} minLength={2} maxLength={31} autoCapitalize="none" spellCheck={false}
              required disabled={pending} />}</FormField>
          <ActionRail label="Режим кода тарифа" appearance="individual"><Button variant="secondary" disabled={pending} onClick={() => setManual(false)}>Использовать автоматический код</Button></ActionRail>
        </> : <>
          <input type="hidden" name="code" value={automaticCode} />
          <p className="admin-plan-code-value">Автоматический код <CodeDisplay>{automaticCode}</CodeDisplay></p>
          <ActionRail label="Действия с кодом тарифа" appearance="unified">
            <Button variant="quiet" disabled={pending} onClick={() => { setManualCode(automaticCode); setManual(true); }}><EditIcon size={16}/>Указать код вручную</Button>
            <Button variant="quiet" disabled={pending} onClick={() => setAutomaticCode(createDraftPlanCode(crypto.randomUUID()))}><RefreshIcon size={16}/>Сгенерировать новый код</Button>
          </ActionRail>
        </>}
      </div>
    </div>} />;
}
function useOfferEditor(plan: Row, offers: Row[], scheduled: boolean, readUnavailable: boolean) {
  const initial = offers[0];
  const [selected, setSelected] = useState(initial?.id ?? "new");
  const [name, setName] = useState(String(initial?.name ?? plan.name ?? ""));
  const [duration, setDuration] = useState(offerDuration(initial?.durationMonths));
  const [currency, setCurrency] = useState<OfferCurrency>(offerCurrency(initial?.currency));
  const [price, setPrice] = useState(offerMajorInput(initial?.amount, currency));
  const [limit, setLimit] = useState(String(initial?.deviceLimit ?? plan.deviceLimit ?? 5));
  const [baseline, setBaseline] = useState(() => ({ selected, name, duration, currency, price, limit }));
  const observedRevision = plan.revision == null ? "" : String(plan.revision);
  const [draftRevision, setDraftRevision] = useState(observedRevision);
  const revisionStale = draftRevisionConflict(draftRevision, observedRevision);
  const [reason, setReason] = useState("");
  const [dueAt, setDueAt] = useState("");
  const [replacement, setReplacement] = useState<string | null>(null);
  const changed = formDraftChanged(baseline, { selected, name, duration, currency, price, limit });
  const minor = offerMinorInput(price, currency);
  function selectOffer(id: string) {
    const offer = offers.find(row => row.id === id);
    const nextCurrency = offerCurrency(offer?.currency);
    const next = { selected:id, name:String(offer?.name ?? plan.name ?? ""),
      duration:offerDuration(offer?.durationMonths), currency:nextCurrency,
      price:offerMajorInput(offer?.amount,nextCurrency), limit:String(offer?.deviceLimit ?? plan.deviceLimit ?? 5) };
    setBaseline(next);
    setDraftRevision(observedRevision);
    setReason(""); setDueAt("");
    setSelected(next.selected); setName(next.name); setDuration(next.duration);
    setCurrency(next.currency); setPrice(next.price); setLimit(next.limit);
  }
  const editing = selected !== "new";
  const selectedOffer = offers.find(row => row.id === selected);
  const selectedMissing = editing && (!selectedOffer || !offerDurations.includes(Number(selectedOffer.durationMonths)) || !offerCurrencies.some(code => code === selectedOffer.currency));
  const comparison = publicationComparison(offers, {
    name: name.trim(), durationMonths: duration, currency, amountMinor: minor, deviceLimit: Number(limit),
  });
  const unchanged = !scheduled && comparison?.unchanged === true;
  // A fresh published-terms read can establish that these terms already
  // exist; an acknowledgement alone, or retained stale data, cannot.
  const termsConfirmed = unchanged && !readUnavailable;
  const termsDirty = changed && !termsConfirmed;
  const draftDirty = termsDirty || reason !== "" || dueAt !== "";
  // Display-only projection of the actual publication fields. Incomplete or
  // invalid input is not replaced with defaults or a previously valid price.
  const previewName = name.trim().length > 0 && name.trim().length <= 80 ? name.trim() : null;
  const previewDuration = offerDurations.includes(duration) ? duration : null;
  const numericLimit = Number(limit);
  const previewLimit = Number.isInteger(numericLimit) && numericLimit >= 1 && numericLimit <= 100 ? numericLimit : null;
  const previewValid = previewName !== null && previewDuration !== null && previewLimit !== null && minor !== null && !selectedMissing;
  const preview = offerDisplay({name:previewName, amountMinor:minor, currency, durationMonths:previewDuration, deviceLimit:previewLimit});
  useEffect(() => {
    if (termsConfirmed && changed) setBaseline({ selected, name, duration, currency, price, limit });
  }, [termsConfirmed, changed, selected, name, duration, currency, price, limit]);
  function requestReplacement(id: string) {
    if (readUnavailable) return;
    if (draftDirty) setReplacement(id); else selectOffer(id);
  }
  const renderFields = (pending: boolean) => <div className="admin-offer-editor">
    {revisionStale && <><p className="admin-meta" role="status">Тариф изменился после открытия редактора. Загрузите актуальные условия перед новой операцией.</p>
      <Button variant="secondary" disabled={pending || readUnavailable} onClick={() => requestReplacement(offers.some(row => row.id === selected) || selected === "new" ? selected : offers[0]?.id ?? "new")}>Загрузить актуальные условия</Button></>}
    {!scheduled && termsDirty && <p className="admin-meta" role="status">Есть неопубликованные изменения условий.</p>}
    {scheduled && draftDirty && <p className="admin-meta" role="status">Есть несохранённые изменения расписания.</p>}
    {unchanged && <p role="status" className="admin-meta">Изменений нет. Эти условия уже опубликованы.</p>}
    {!comparison && <p className="admin-meta">Нет подтверждённых условий для сравнения за этот период в выбранной валюте.</p>}
    {comparison?.prior && !unchanged && offers.some(row => row.currency === currency && row.durationMonths === duration && row.priceActive === false) &&
      <p className="admin-meta">Публикация снова включит эту цену.</p>}
    {selectedMissing && <p className="admin-meta" role="status">Условия выбранного предложения недоступны для редактирования. Выберите другое предложение.</p>}
    {offers.length > 0 || editing ? <FormField label="Предложение">{control =>
      <Select {...control} data-offer-selection value={selected} disabled={pending || readUnavailable} onChange={event => requestReplacement(event.target.value)}>
        {selectedMissing && <option value={selected}>Предложение изменилось · выберите заново</option>}
        {offers.map(row => <option key={row.id} value={row.id}>{String(row.currency)} · {String(row.durationMonths)} мес.</option>)}
        <option value="new">Добавить другой период или валюту</option>
      </Select>}</FormField> : null}
    <FormField label="Название">{control => <Input {...control} name="name" value={name} onChange={event => setName(event.target.value)} maxLength={80} required disabled={pending}/>}</FormField>
    <div className="admin-offer-editor-pair">
      <FormField label="Период">{control => <Select {...control} data-offer-period value={duration} disabled={pending || editing} onChange={event => setDuration(Number(event.target.value))}>
        {offerDurations.map(months => <option key={months} value={months}>{months} мес.</option>)}
      </Select>}</FormField>
      <FormField label="Валюта">{control => <Select {...control} data-offer-currency value={currency} disabled={pending || editing} onChange={event => { setCurrency(offerCurrency(event.target.value)); setPrice(""); }}>
        {offerCurrencies.map(code => <option key={code} value={code}>{code}</option>)}
      </Select>}</FormField>
    </div>
    <input type="hidden" name="durationMonths" value={duration}/>
    <input type="hidden" name="currency" value={currency}/>
    <FormField label={currency === "RUB" ? "Стоимость, ₽" : currency === "USD" ? "Стоимость, USD" : "Стоимость, XTR"} hint={currency === "XTR" ? "Целое количество Stars." : "Сумма в основных единицах, например 200 или 199,90."}>{control =>
      <Input {...control} key={currency} name="amountMajor" value={price} inputMode={currency === "XTR" ? "numeric" : "decimal"} required maxLength={12} disabled={pending}
        ref={node => { node?.setCustomValidity(selectedMissing ? "Выберите актуальное предложение." : minor === null && price ? "Укажите допустимую положительную сумму." : ""); }}
        onChange={event => setPrice(event.target.value)}/>}</FormField>
    <input type="hidden" name="amountMinor" value={minor ?? ""}/>
    <FormField label="Лимит устройств">{control => <PrecisionInput {...control} name="deviceLimit" type="number" unit="шт." leadingIcon={MonitorIcon} value={limit}
      onChange={event => setLimit(event.target.value)} min={1} max={100} step={1} required disabled={pending}/>}</FormField>
    {!editing && offers.length > 0 && <p className="admin-meta">Совпадающие период и валюта обновят условия существующего предложения.</p>}
    {scheduled && <FormField label="Дата и время">{control => <Input {...control} name="dueAt" type="datetime-local" value={dueAt} onChange={event => setDueAt(event.target.value)} required disabled={pending}/>}</FormField>}
    <div data-offer-preview-valid={previewValid}>
      <p className="admin-meta">Предпросмотр витрины · не подтверждает публикацию или доступность покупки.</p>
      <OfferCard {...preview} mode="preview"/>
      {!previewValid && <p className="admin-meta">Укажите корректные условия предложения.</p>}
    </div>
    <ConfirmDialog open={replacement !== null} title="Отменить изменения?" appearance="quiet" impact="attention"
      cancelLabel="Продолжить редактирование" confirmLabel="Отменить изменения" confirmDisabled={pending || readUnavailable}
      onClose={() => setReplacement(null)} onConfirm={() => {
        if (replacement === null || pending || readUnavailable) return;
        // Apply the latest available selection only after explicit consent.
        if (replacement !== "new" && !offers.some(row => row.id === replacement)) { setReplacement(null); return; }
        selectOffer(replacement); setReplacement(null);
      }}><p>Текущие условия, причина и дата не будут сохранены. Новая команда не отправляется.</p></ConfirmDialog>
  </div>;
  function discardDraft() {
    // Leaving a same-route query entry may keep this component mounted.
    // Reset local edits without silently accepting a different server revision.
    setSelected(baseline.selected); setName(baseline.name); setDuration(baseline.duration);
    setCurrency(baseline.currency); setPrice(baseline.price); setLimit(baseline.limit);
    setReason(""); setDueAt(""); setReplacement(null);
  }
  return { renderFields, unchanged, draftDirty, draftRevision, revisionStale, reason, setReason, discardDraft };
}

function PublicationHistory({ id }: { id: string }) {
  const [cursor, setCursor] = useState<string>();
  const query = useAdmin<Page>("/plans/" + encodeURIComponent(id) + "/publications" +
    (cursor ? "?cursor=" + encodeURIComponent(cursor) : ""));
  const page = query.data;
  return <>
    <RequestState state={query} label="Загружаем историю расписания…" retryInToolbar={Boolean(page) && !readDenied(query)} />
    {page && !readDenied(query) && <>
      <ReadListToolbar label="Управление историей расписания" state={query} refreshLabel="Обновить историю расписания"
        firstLabel="К началу истории расписания" nextLabel="Следующая страница расписания"
        onFirst={cursor ? () => setCursor(undefined) : undefined}
        onNext={page.nextCursor ? () => setCursor(page.nextCursor!) : undefined} />
      <Table recordCards statusSource="/plans/publications" rows={page.items} paginated={Boolean(cursor)}
        emptyConfirmed={!query.isError && !query.isPending} columns={["name", "status", "dueAt", "finishedAt", "amountMinor", "durationMonths"]}/>
    </>}
  </>;
}

export function PlanOfferAction({ plan, offer, readUnavailable }: { plan: Row; offer: Row; readUnavailable: boolean }) {
  return <Action readUnavailable={readUnavailable} retainWhileActive title={`Снять предложение · ${offer.currency} · ${offer.durationMonths} мес.`}
    operation="plan.retire_offer" permission="plans:write" target={plan.id} version={String(plan.revision)} payload={{ offerId: offer.id }} />;
}
export function PlanActions({ plan, offers, publications, section, readUnavailable = false }: { plan: Row; offers: Row[]; publications: Row[]; section: "publication" | "schedule" | "management"; readUnavailable?: boolean }) {
  const allowed = useCan("plans:write");
  const {entry:recovery}=usePublicationRecovery(allowed ? plan.id : undefined);
  const publication=recovery?.operation==="plan.publish" ? recovery : undefined;
  const schedule=recovery?.operation==="plan.schedule" ? recovery : undefined;
  const version = String(plan.revision);
  const editor = useOfferEditor(plan, offers, section === "schedule", readUnavailable);
  const [historyOpen, setHistoryOpen] = useState(false);
  const groups = publicationGroups(publications);
  const pending = groups.pending[0];
  const fields = [
    { name: "name", label: "Название" },
    { name: "durationMonths", label: "Период", type: "number" as const },
    { name: "currency", label: "Валюта" },
    { name: "amountMinor", label: "Стоимость", type: "number" as const },
    { name: "deviceLimit", label: "Лимит устройств", type: "number" as const },
  ];
  const baseline = (body: Record<string, unknown>) => publicationComparison(offers, body)?.prior;
  if (section === "publication") return allowed ? <ActionRail label="Основные действия тарифа" appearance="hybrid" layout="disclosures">
    {plan.isActive || publication && publication.phase!=="acknowledged" ? <Action readUnavailable={readUnavailable} key={plan.id} priority="primary" retainWhileActive triggerLabel={offers.length ? "Изменить условия" : "Опубликовать предложение"} title={offers.length ? "Изменить условия предложения" : "Опубликовать предложение"} operation="plan.publish" permission="plans:write" target={plan.id} version={editor.draftRevision}
      baseline={baseline} fields={fields} renderFields={editor.renderFields} submitDisabled={editor.unchanged} draftDirty={editor.draftDirty}
      draftRevisionStale={editor.revisionStale} draftReason={{value:editor.reason,onChange:editor.setReason}} onDiscardDraft={editor.discardDraft}
      context={pending ? plan.id + " · После публикации ожидающее расписание устареет." : undefined}/>
      : <Action readUnavailable={readUnavailable} priority="primary" retainWhileActive title="Активировать тариф для новых публикаций" operation="plan.update" permission="plans:write"
        target={plan.id} version={version} payload={{ isActive: true }} />}
    <Action readUnavailable={readUnavailable} key={"draft-"+plan.id} retainWhileActive iconOnly title="Обновить черновик тарифа" operation="plan.update" permission="plans:write"
      fields={[{ name: "name", label: "Название", value: String(plan.name) },
        { name: "deviceLimit", label: "Лимит устройств", type: "number", value: Number(plan.deviceLimit), precision: { unit: "шт.", icon: MonitorIcon } }]} target={plan.id} version={version}/>
  </ActionRail> : null;
  if (section === "schedule") return <section className="mz-card panel admin-plan-schedule">
    <h2>Расписание публикаций</h2>
    {groups.pending.length ? <RecordList label="Запланированные публикации">{groups.pending.map(row => <li key={row.id}>
      <RecordCard density="compact" reference="Запланированная публикация" title={String(row.name ?? "—")}
        status={<StatusView presentation={lookupStatus(offerPublication, row.status, "admin")} mode="compact"/>}
        body={<Facts data={row} keys={["dueAt","amountMinor","durationMonths"]}/>}
        action={pending?.id === row.id ? <Action readUnavailable={readUnavailable} retainWhileActive title="Отменить запланированную публикацию" operation="plan.cancel_schedule" permission="plans:write"
          target={plan.id} version={version} payload={{ publicationId: row.id }} context={String(row.name)}/> : undefined}/>
    </li>)}</RecordList>
      : <p className="admin-meta">Нет запланированных публикаций.</p>}
    {(Boolean(plan.isActive) && !pending || schedule && schedule.phase!=="acknowledged") && <Action readUnavailable={readUnavailable} key={"schedule-"+plan.id} retainWhileActive title="Запланировать изменение" operation="plan.schedule" permission="plans:write"
      target={plan.id} version={editor.draftRevision} fields={[...fields, { name: "dueAt", label: "Дата и время", type: "datetime-local" }]}
      draftDirty={editor.draftDirty} draftRevisionStale={editor.revisionStale} draftReason={{value:editor.reason,onChange:editor.setReason}} onDiscardDraft={editor.discardDraft}
      renderFields={working => <><p className="admin-meta">Время устройства. Если тариф изменится, запланированная версия не заменит новые условия.</p>{editor.renderFields(working)}</>} />}
    <Disclosure label="История запланированных публикаций" onToggle={event => setHistoryOpen(event.currentTarget.open)}>
      {historyOpen && <PublicationHistory id={plan.id}/>}
    </Disclosure>
  </section>;
  return allowed && Boolean(plan.isActive) ? <section className="mz-card panel admin-list-results" aria-label="Управление всеми предложениями">
    <h2>Управление продажами</h2>
    <Action readUnavailable={readUnavailable} retainWhileActive title="Снять все предложения тарифа" operation="plan.retire" permission="plans:write" target={plan.id} version={version} />
  </section> : null;
}
function PanelAccessActions({ row }: { row: Row }) {
  const [showDevices, setShowDevices] = useState(false);
  const query = useAdmin<PanelAccessManagement>(`/users/${row.id}/panel-access`, 5_000);
  const data = readDenied(query) ? undefined : query.data;
  const current = data?.actions.find(action => ["QUEUED", "DISPATCHED", "REVIEW"].includes(action.status));
  const observedAction = current ?? data?.actions[0];
  const context = String(row.email ?? row.id);
  const unavailable = query.isError;
  return <section className="mz-card panel admin-panel-access">
    <h2>Ссылка и устройства</h2>
    <RequestState state={query} layout="compact-records" label="Получаем сведения о подключении…" retryInToolbar={Boolean(data)}/>
    {data && <ReadListToolbar label="Управление данными подключения" state={query} refreshLabel="Обновить данные подключения"/>}
    {data && unavailable && <p className="mz-load-stale-list" role="status">Показаны последние доступные данные. Новые операции недоступны до обновления.</p>}
    {data && !data.enabled && <SemanticEmptyState kind="restricted" density="compact" title="Управление подключением недоступно"/>}
    {data?.enabled && <>
      <p>У клиента осталось перевыпусков {data.remaining} из 2.</p>
      {observedAction && <RecordCard density="compact" reference={current ? "Текущая операция подключения" : "Последняя операция подключения"}
        title={"Операция · " + shortReference(observedAction.id)}
        status={<StatusView presentation={lookupStatus(panelAccessStatus, observedAction.status, "admin")} mode="detailed"/>}
        body={<Facts data={observedAction} keys={["id","kind","createdAt","updatedAt"]}/>}
        action={current?.status === "REVIEW" ? <Action key={current.id} readUnavailable={unavailable} title="Повторить проверку результата" operation="user.panel_access.recheck"
          permission="access:write" target={row.id} version={data.version} payload={{ actionId: current.id }} context={context}/> : undefined}/>}

      {!current && <Action readUnavailable={unavailable} title="Принудительно перевыпустить ссылку" operation="user.panel_access.request" permission="access:write"
        target={row.id} version={data.version} payload={{ kind: "ROTATE" }} context={context} />}
      {data.remaining < 2 && <Action readUnavailable={unavailable} title="Восстановить лимит перевыпусков" operation="user.panel_access.reset_budget"
        permission="access:write" target={row.id} version={data.version} context={context} />}
      <Button variant="secondary" aria-expanded={showDevices} onClick={() => setShowDevices(!showDevices)}>
        {showDevices ? "Скрыть устройства" : "Показать устройства"}
      </Button>
      {showDevices && <PanelDeviceActions row={row} version={data.version} blocked={Boolean(current)} parentUnavailable={unavailable} />}
    </>}
  </section>;
}

function PanelDeviceActions({ row, version, blocked, parentUnavailable }: { row: Row; version: string; blocked: boolean; parentUnavailable: boolean }) {
  const query = useAdmin<OwnerDevices>(`/users/${row.id}/panel-devices`, 10_000);
  const context = String(row.email ?? row.id);
  const data = readDenied(query) ? undefined : query.data;
  const unavailable = parentUnavailable || query.isError;
  return <section className="admin-panel-devices" aria-label="Устройства клиента">
    <RequestState state={query} layout="compact-records" label="Получаем устройства…" retryInToolbar={Boolean(data)}/>
    {data && <ReadListToolbar label="Управление списком устройств" state={query} refreshLabel="Обновить устройства"
      context={<span className="mz-data-list-count">Зарегистрировано устройств: {adminNumber(data.total)}</span>}/>}
    {data && unavailable && <p className="mz-load-stale-list" role="status">Показаны последние доступные данные. Новые операции недоступны до обновления.</p>}
    {data && !query.isError && !data.items.length && <SemanticEmptyState kind="quiet" density="compact" icon={MonitorIcon} title={data.total === 0 ? "Зарегистрированных устройств пока нет." : "В полученном списке нет записей."}/>}
    {!blocked && Boolean(data?.total) && <Action readUnavailable={unavailable} title="Отвязать все устройства" operation="user.panel_access.request"
      permission="access:write" target={row.id} version={version} payload={{ kind: "UNLINK_ALL" }} context={context} />}
    {data && data.items.length > 0 && <RecordList>{data.items.map((device, index) => <li key={device.selector ?? device.registeredAt + index}>
      <DeviceRecord name={device.model || device.platform || "Модель не указана"} icon={deviceRecordIcon(device.platform)}
        platform={device.model ? device.platform : null} registered={adminTime(device.registeredAt, "record")} updated={adminTime(device.updatedAt, "record")}
        status={unavailable ? "STALE" : "REGISTERED"}
        action={!blocked && device.selector ? <Action readUnavailable={unavailable} title="Отвязать устройство" iconOnly operation="user.panel_access.request"
          permission="access:write" target={row.id} version={version} payload={{ kind: "UNLINK_ONE", selector: device.selector }}
          context={context + " · " + (device.model || device.platform || "Устройство")} /> : undefined}/>
    </li>)}</RecordList>}
  </section>;
}

function subscriptionChangeContext(row: Row) {
  const coverage = row.coverage as { termType?: string; endsAt?: string | null; deviceLimit?: number | null } | null;
  const ends = adminTime(coverage?.endsAt, "audit");
  return `Текущее окончание: ${coverage?.termType === "UNLIMITED" ? "∞ Бессрочно · " : ""}${ends}. Лимит устройств: ${coverage?.deviceLimit ?? "—"}.`;
}

type InitialOffer = { version: string; manual: boolean; preset: string | null };
type GrantMode = "months" | "date" | "preset" | "unlimited";
const initialGrantWarning = "Нет подтверждённого Telegram или email. Без этих контактов можно создать второй профиль.";
const initialGrantManualProof = "Я проверил клиента и панель вручную. Существующий профиль мне неизвестен. Риск дублирования принимаю.";

function InitialGrant({ row, offer }: { row: Row; offer: InitialOffer }) {
  const [mode, setMode] = useState<GrantMode>("months");
  const [manualConfirmed, setManualConfirmed] = useState(false);
  const preset = mode === "preset" && offer.preset;
  const term = mode === "months" || mode === "date" ? "FINITE" : "UNLIMITED";
  const customer = String(row.mztName ?? row.email ?? row.id);
  const chooseMode = (next: GrantMode) => { setMode(next); setManualConfirmed(false); };
  return <Action title="Выдать подписку" operation="subscription.initial" permission="subscription:initial"
    target={row.id} version={offer.version} priority="primary" retainWhileActive
    context={customer} submitDisabled={offer.manual && !manualConfirmed}
    payload={{ term, manual: false, ...(preset ? { expiresAt: preset } : {}) }}
    fields={[
      { name: "term", label: "Срок", options: [{ value: "FINITE", label: "Срочная" }, { value: "UNLIMITED", label: "Бессрочная" }] },
      { name: "durationMonths", label: "Месяцев", type: "number" },
      { name: "expiresAt", label: "Окончание", type: "datetime-local" },
      { name: "deviceLimit", label: "Лимит устройств", type: "number" },
      { name: "manual", label: "Ручная проверка без подтверждённых контактов", type: "checkbox" },
    ]}
    formPresentation={{
      className: "admin-initial-grant", reasonLabel: "Основание выдачи", prepareLabel: "Проверить параметры",
      confirmationTitle: "Подтверждение выдачи", confirmLabel: "Подтвердить выдачу",
      onChange: event => {
        if (!(event.target instanceof HTMLInputElement && event.target.name === "manual")) setManualConfirmed(false);
      },
      afterReason: pending => <>
        {offer.manual ? <section className="admin-grant-manual" aria-label="Ручная проверка">
          <Feedback tone="attention"><strong>Требуется ручная проверка</strong><p>{initialGrantWarning}</p>
            <p>Проверьте клиента и панель вручную перед выдачей.</p></Feedback>
          <Checkbox name="manual" required disabled={pending} checked={manualConfirmed}
            onChange={event => setManualConfirmed(event.target.checked)}>{initialGrantManualProof}</Checkbox>
        </section> : <p className="admin-grant-note admin-meta"><ShieldIcon size={18}/>Перед созданием профиля магазин проверит совпадения в панели.</p>}
        <div className="admin-grant-footer"><div><span className="admin-meta">Стоимость выдачи</span><strong>Бесплатно</strong></div>
          <p className="admin-meta">Подключение станет доступно после подтверждения панели.</p></div>
      </>,
      review: facts => <>
        <section className="admin-grant-review-card">
          <span className="admin-meta">Получатель</span><h3>{facts.context ?? facts.targetId}</h3>
          <RecordFacts divided items={[
            {key:"term",label:"Срок подписки",value:facts.command.term === "UNLIMITED" ? "Бессрочно" : typeof facts.command.durationMonths === "number" ? adminNumber(facts.command.durationMonths) + " мес." : adminTime(facts.command.expiresAt, "audit")},
            {key:"devices",label:"Лимит устройств",value:typeof facts.command.deviceLimit === "number" ? adminNumber(facts.command.deviceLimit) : "—",numeric:true},
            {key:"source",label:"Источник",value:"Административный"},
            {key:"cost",label:"Стоимость",value:"Бесплатно"},
            {key:"verification",label:"Проверка",value:facts.command.manual === true ? "Ручная" : "По подтверждённому контакту"},
            {key:"reason",label:"Основание выдачи",value:facts.reason ?? "—",wide:true},
          ]}/>
        </section>
        {facts.command.manual === true && <Feedback tone="attention"><strong>Ручная проверка</strong><p>{initialGrantWarning}</p><p>{initialGrantManualProof}</p></Feedback>}
        <p className="admin-grant-note admin-meta"><ClockIcon size={18}/>После подтверждения будет запущена проверка и выдача доступа. Подключение не считается готовым до подтверждения панели.</p>
        <Disclosure label="Технические сведения" icon={MoreHorizontalIcon}>
          <RecordFacts density="compact" items={[
            {key:"target",label:"Идентификатор клиента",value:<CodeDisplay>{facts.targetId}</CodeDisplay>,wide:true},
            {key:"version",label:"Версия проверенных параметров",value:<CodeDisplay>{facts.expectedVersion}</CodeDisplay>,wide:true},
            ...(typeof facts.command.expiresAt === "string" ? [{key:"end",label:facts.command.term === "UNLIMITED" ? "Техническое окончание" : "Точная дата окончания",value:adminTime(facts.command.expiresAt,"audit"),wide:true}] : []),
          ]}/>
        </Disclosure>
      </>,
    }}
    renderFields={pending => <>
      <section className="admin-grant-customer">
        <div className="admin-grant-customer-heading"><UserIcon size={24}/><div><span className="admin-meta">Клиент</span><h3>{customer}</h3></div>
          <span className="admin-meta">Аккаунт активен</span></div>
        <RecordFacts density="compact" items={[
          {key:"subscription",label:"Существующая подписка",value:"Отсутствует"},
          {key:"binding",label:"Известная привязка",value:"Не найдена"},
          {key:"contact",label:"Подтверждённый контакт",value:offer.manual ? "Отсутствует" : "Есть"},
        ]}/>
      </section>
      <section className="admin-grant-parameters" aria-label="Параметры подписки">
        <h3>Параметры подписки</h3>
        <fieldset className="mz-command-choices admin-grant-choice"><legend>Тип срока</legend>
          {(["FINITE","UNLIMITED"] as const).map(value => <label key={value} className="mz-command-choice">
            <input type="radio" name="grantTermChoice" value={value} checked={term === value} disabled={pending}
              onChange={() => chooseMode(value === "FINITE" ? "months" : offer.preset ? "preset" : "unlimited")}/>
            <span>{value === "FINITE" ? "Срочная" : "Бессрочная"}</span><CheckIcon size={16}/>
          </label>)}
        </fieldset>
        <FormField label="Способ задания срока">{control => <Select {...control} name="grantMode" value={mode} disabled={pending} onChange={event => chooseMode(event.target.value as GrantMode)}>
          {term === "FINITE" ? <><option value="months">Длительность</option><option value="date">Точная дата</option></> :
            <>{offer.preset && <option value="preset">По текущему дню</option>}<option value="unlimited">Точная дата</option></>}
        </Select>}</FormField>
        {mode === "months" ? <fieldset className="mz-command-choices admin-grant-choice admin-grant-durations"><legend>Продолжительность</legend>
          {offerDurations.map((months,index) => <label key={months} className="mz-command-choice">
            <input type="radio" name="durationMonths" value={months} defaultChecked={index === 0} required disabled={pending}/>
            <span>{months} мес.</span><CheckIcon size={16}/>
          </label>)}
        </fieldset> : preset ? <div className="admin-grant-preset"><strong>Бессрочный доступ</strong>
          <p className="admin-meta">Дополнительное продление не требуется.</p><p className="admin-meta">Техническое окончание · {adminTime(preset, "audit")}</p></div> :
          <FormField key={mode} label="Дата окончания" hint={term === "UNLIMITED" ? "Местное время. Год окончания — 2099 или позднее по UTC." : "Местное время. Тип срока сервер проверит по UTC."}>{control =>
            <Input {...control} type="datetime-local" name="expiresAt" required disabled={pending}/>}</FormField>}
        <div className="admin-grant-limit"><FormField label="Лимит устройств">{control =>
          <PrecisionInput {...control} name="deviceLimit" type="number" unit="устройств" leadingIcon={MonitorIcon} min={1} max={2147483647} required disabled={pending}/>}</FormField></div>
      </section>
    </>}/>;
}

const accountLabels = {
  addEmail: "Добавление почты", changeEmail: "Смена почты", linkTelegram: "Привязка Telegram",
  replaceTelegram: "Замена Telegram", linkGoogle: "Привязка Google", unlink: "Отключение способов входа",
};
const capabilities = Object.keys(accountLabels) as (keyof typeof accountLabels)[];
type Rules = Record<keyof typeof accountLabels, boolean>;
type Activation = { mode: string; email: boolean; google: boolean; telegram: boolean };
function IdentityLimits({ id }: { id: string }) {
  const query = useAdmin<{ denied: string[]; effective: Rules; version: number; contactState?: string;
    contactRecovery?: { id: string; revision: number; reviewId?: string } }>(`/users/${id}/identity-limits`);
  const data = query.data;
  if (!data) return null;
  return <>
    <h3>Управление способами входа</h3>
    {data.contactState && <p>{data.contactState === "SYNCED" ? "Контакты синхронизированы" :
      data.contactState === "REVIEW" ? "Конфликт контактов. Проверьте профиль." : "Ожидается проверка контактов панели"}</p>}
    {data.contactRecovery && <>
      <Action key={data.contactRecovery.id + "-check"} title="Перепроверить контакт" operation="user.contact_review"
        permission="registration:policy" target={id} version={data.contactRecovery.revision}
        context="Проверка не разрешает повторную отправку контакта."
        payload={{ transitionId: data.contactRecovery.id, decision: "RECHECK" }}/>
      {data.contactRecovery.reviewId && <Action key={data.contactRecovery.reviewId} title="Разрешить повторную запись контакта"
        operation="user.contact_review" permission="registration:policy" target={id} version={data.contactRecovery.revision}
        context="Worker повторно проверит профиль и отсутствие конфликта перед записью."
        payload={{ transitionId: data.contactRecovery.id, reviewId: data.contactRecovery.reviewId, decision: "RETRY" }}/>}
    </>}
    {capabilities.map(key => <p key={key}>{accountLabels[key]} · {data.effective[key] ? "Разрешено политикой" :
      data.denied.includes(key) ? "Индивидуальный запрет" : "Запрет магазина"}</p>)}
    <Action key={data.version} title="Ограничить способы изменения" operation="user.identity_limits"
      permission="registration:policy" target={id} version={data.version}
      context="Снимите все запреты, чтобы вернуть правила магазина."
      fields={capabilities.map(name => ({ name, type: "checkbox", label: "Запретить · " + accountLabels[name], value: String(data.denied.includes(name)) }))}/>
  </>;
}

export function AccessActions({ row, section }: { row: Row; section: "account" | "subscription" | "devices" }) {
  const canLimit = useCan("registration:policy");
  const canIssue = useCan("subscription:initial");
  const offer = row.initialOffer as InitialOffer | null;
  const canManagePanel = useCan("access:write");
  const subscription = row.subscription as { id: string; revision: number; canChange?: boolean; binding: { blockedReason?: string; remoteUserId?: string | null } | null; holds: Row[] } | null;
  const revision = subscription?.revision ?? 0;
  if (section === "devices") return canManagePanel && subscription?.binding ? <PanelAccessActions row={row} /> : <p className="admin-meta">Управление устройствами недоступно.</p>;
  if (section === "account") return <>
    {canLimit && <IdentityLimits id={row.id} />}
    {row.activation === "PENDING" && row.status === "ACTIVE" && <Action title="Активировать аккаунт вручную"
      operation="user.activate" permission="users:write" target={row.id} version={String(row.version)}
      context={String(row.email ?? row.id)} />}
    <Action title={row.status === "BLOCKED" ? "Восстановить вход" : "Заблокировать вход"} operation="user.account_status"
      permission="users:write" target={row.id} version={String(row.version)} payload={{ status: row.status === "BLOCKED" ? "ACTIVE" : "BLOCKED" }} />
  </>;
  return <>
    {canIssue && !subscription && offer && <InitialGrant key={row.id + offer.version} row={row} offer={offer}/>}
    <Action title="Удержать VPN-доступ" operation="user.hold" permission="access:write" target={row.id} version={revision}
      fields={[{ name: "kind", label: "Основание", options: [{ value: "ADMIN", label: "Решение администратора" }, { value: "FRAUD", label: "Подозрение на мошенничество" }, { value: "SERVICE_CONFLICT", label: "Конфликт обслуживания" }] }]} />
    {subscription?.holds.filter(hold => !hold.releasedAt && String(hold.source ?? "").startsWith("staff:")).map(hold =>
      <Action key={hold.id} title={"Снять удержание · " + shortReference(hold.id)} operation="user.release_hold"
        permission="access:write" target={row.id} version={revision} payload={{ holdId: hold.id }} />)}
    {Boolean(revision) && <Action title="Сверить актуальное назначение" operation="user.reconcile_access" permission="jobs:write"
      target={row.id} version={revision} />}
    {subscription?.binding?.blockedReason === "PANEL_IDENTITY_CONFLICT" && subscription.binding.remoteUserId === null &&
      <Action title="Перепроверить коллизию имени на панели" operation="user.binding_review"
        permission="bindings:write" target={row.id} version={revision} payload={{ decision: "RECHECK_UNCLAIMED_USERNAME" }}
        fields={[{ name: "reviewId", label: "ID операторского дела" }]} />}
    {subscription?.binding?.blockedReason && <Action title="Подтвердить сохранение запрета" operation="user.binding_review"
      permission="bindings:write" target={row.id} version={revision} payload={{ decision: "KEEP_HOLD" }}
      fields={[{ name: "reviewId", label: "ID операторского дела" }]} />}
    {subscription?.canChange && subscription.binding?.remoteUserId && <>
      {typeof row.unlimitedPreset === "string" && <Action title="Сделать бессрочной" operation="subscription.change"
        permission="subscription:adjust" target={row.id} version={revision}
        context={subscriptionChangeContext(row) + " Новое окончание: " + adminTime(row.unlimitedPreset, "audit")}
        payload={{ kind: "EXTEND", expiresAt: row.unlimitedPreset }} />}
      <Action title="Продлить подписку" operation="subscription.change" permission="subscription:adjust" target={row.id} version={revision}
        context={subscriptionChangeContext(row)} payload={{ kind: "EXTEND" }} fields={[{ name: "expiresAt", label: "Новая дата окончания", type: "datetime-local" }]} />
    </>}
    <SubscriptionAdditionalActions row={row} revision={revision} canChange={Boolean(subscription?.canChange && subscription.binding?.remoteUserId)} />
    {Boolean(revision) && <Action title="Компенсировать время инцидента" operation="subscription.compensate"
      permission="subscription:adjust" target={row.id} version={revision} fields={[
        { name: "incidentId", label: "ID инцидента" }, { name: "affectedPeriodId", label: "ID затронутого периода" },
        { name: "durationSeconds", type: "number", label: "Длительность в секундах", precision: { unit: "сек", icon: ClockIcon } },
      ]} />}
  </>;
}

function DeviceLimitAction({ row, revision, onActivityChange }: {
  row: Row; revision: number; onActivityChange?: (active: boolean) => void;
}) {
  const [inherit, setInherit] = useState(false);
  return <Action embedded title="Изменить лимит устройств" operation="subscription.change" permission="subscription:adjust"
    target={row.id} version={revision} context={subscriptionChangeContext(row)} onActivityChange={onActivityChange}
    payload={inherit ? { kind: "DEVICES", deviceLimit: null } : { kind: "DEVICES" }}
    fields={inherit ? [] : [{ name: "deviceLimit", label: "Новый лимит", type: "number" }]}
    renderFields={pending => <>
      <Checkbox checked={inherit} disabled={pending} onChange={event => setInherit(event.target.checked)}>Наследовать лимит панели</Checkbox>
      {!inherit && <FormField label="Новый лимит" hint="0 — без ограничения">{control =>
        <PrecisionInput {...control} name="deviceLimit" type="number" unit="шт." leadingIcon={MonitorIcon}
          min={0} max={2147483647} required disabled={pending}/>}</FormField>}
    </>}/>;
}

// Keep the existing command instances, permission checks and execution policy.
function SubscriptionAdditionalActions({ row, revision, canChange }: { row: Row; revision: number; canChange: boolean }) {
  const canAccess = useCan("access:write");
  const canAdjust = useCan("subscription:adjust");
  const [activeIds, setActiveIds] = useState<string[]>([]);
  const activity = useMemo(() => Object.fromEntries(["link", "shorten", "devices"].map(id => [id, (active: boolean) => {
    setActiveIds(previous => active === previous.includes(id) ? previous : active ? [...previous, id] : previous.filter(value => value !== id));
  }])), []);
  const items: CommandDockItem[] = [];
  if (canAdjust && canChange) {
    items.push({ id: "devices", label: "Изменить лимит устройств", group: "Параметры подписки", icon: <MonitorIcon size={20}/>,
      content: <DeviceLimitAction row={row} revision={revision} onActivityChange={activity.devices} /> });
    items.push({ id: "shorten", label: "Сократить подписку", group: "Параметры подписки", impact: "critical", icon: <CalendarMinusIcon size={20}/>,
      content: <Action embedded title="Сократить подписку" operation="subscription.change" permission="subscription:adjust"
        target={row.id} version={revision} context={subscriptionChangeContext(row)} payload={{ kind: "SHORTEN" }}
        fields={[{ name: "expiresAt", label: "Новая дата окончания", type: "datetime-local" }]} onActivityChange={activity.shorten} /> });
  }
  if (canAccess && typeof row.subscriptionLinkPolicy === "string") {
    items.push({ id: "link", label: "Изменить доступ к ссылке подписки", group: "Управление доступом", icon: <KeyIcon size={20}/>,
      content: <Action embedded title="Изменить доступ к ссылке подписки" operation="user.subscription_link_policy" permission="access:write"
        target={row.id} version={String(row.version)} fields={[{ name: "policy", label: "Политика", options: [
          { value: "INHERIT", label: "Наследовать настройку магазина" }, { value: "ALLOW", label: "Разрешить получение" },
          { value: "DENY", label: "Запретить получение" },
        ], value: row.subscriptionLinkPolicy }]} onActivityChange={activity.link} /> });
  }
  return <ActionPortal label="Дополнительные действия" items={items} lockedOpen={activeIds.find(id => items.some(item => item.id === id))} />;
}

export function OrderActions({ row }: { row: Row }) {
  const canFinance = useCan("finance:read");
  return <>
    <Action title="Открыть дело и запросить сверку оплаты" operation="order.reconcile" permission="finance:reconcile"
      target={row.id} version={String(row.version)} fields={[{ name: "attemptId", label: "ID попытки (необязательно)", required: false }]} />
    {canFinance && <Refunds row={row} />}
  </>;
}
function Refunds({ row }: { row: Row }) {
  const query = useAdmin<Page>(`/orders/${row.id}/refunds`);
  const actor = useSession()!.user.id;
  const version = String(row.version);
  const [requestActive, setRequestActive] = useState(false);
  const [activeApprovals, setActiveApprovals] = useState<string[]>([]);
  const approvalActivity = useMemo(() => Object.fromEntries((query.data?.items ?? []).map(refund => [refund.id, (active: boolean) => {
    setActiveApprovals(ids => active ? (ids.includes(refund.id) ? ids : [...ids, refund.id]) : (ids.includes(refund.id) ? ids.filter(id => id !== refund.id) : ids));
  }])), [query.data?.items]);
  return <section className="mz-card panel"><h2>Намерения возврата</h2>
    <p>Одобрение резервирует сумму. Исполнение провайдером закрыто до приёмки интеграции.</p>
    <RequestState state={query} retryInToolbar={Boolean(query.data) && !readDenied(query) && !requestActive && activeApprovals.length === 0} />
    {query.data && !readDenied(query) && <ReadListToolbar label="Управление намерениями возврата" state={query} refreshLabel="Обновить намерения возврата"
      disabled={requestActive || activeApprovals.length > 0} context={<DataListCount count={query.data.items.length} formatCount={adminNumber}/>} />}
    {query.data && !readDenied(query) && (query.data.items.length > 0 || (!query.isError && !query.isPending)) &&
      (query.data.items.length ? <RecordList label="Намерения возврата">{query.data.items.map(refund => <li key={refund.id}>
        <RecordCard density="compact" reference="Намерение возврата" title={financialPreviewAmount(refund.amountMinor, refund.currency) ?? "Сумма неизвестна"}
          status={<StatusView presentation={lookupStatus(refundApprovalStatus, refund.status, "admin")} mode="compact"/>}
          body={<Facts data={refund} keys={["id","currency","expiresAt"]}/>}
          action={refund.status === "AWAITING_APPROVAL" && refund.initiatorId !== actor ?
            <Action readUnavailable={query.isError} retainWhileActive onActivityChange={approvalActivity[refund.id]} title={"Одобрить возврат · " + shortReference(refund.id)} triggerLabel="Одобрить возврат" operation="refund.approve"
              permission="finance:refund" target={row.id} version={version} payload={{ refundId: refund.id }} financialFacts={{amountMinor:refund.amountMinor,currency:refund.currency}} /> : undefined}/>
      </li>)}</RecordList> : <SemanticEmptyState kind="quiet" title="Намерений возврата пока нет"/>)}
    <Action readUnavailable={query.isPending || query.isError} retainWhileActive onActivityChange={setRequestActive} title="Зарезервировать возврат" operation="refund.request" permission="finance:refund" target={row.id} version={version}
      fields={[{ name: "captureId", label: "ID подтверждённого поступления" }, { name: "amountMinor", label: "Сумма в минимальных единицах" },
        { name: "currency", label: "Валюта", options: ["RUB", "USD", "XTR"] }]} />
  </section>;
}
export function Invite(options: CreateActionOptions = {}) {
  return <Action {...options} retainWhileActive title="Пригласить сотрудника" operation="staff.invite" permission="staff:write" version={0}
    target={body => String(body.email).toLowerCase()} fields={[{ name: "email", label: "Служебная почта", type: "email" },
      { name: "role", label: "Роль", options: ["SUPPORT", "ADMIN"] }]} />;
}
export function StaffCreate(options: CreateActionOptions = {}) {
  return <Action {...options} retainWhileActive title="Создать сотрудника" operation="staff.create" permission="staff:write" target="new" version={0}
    fields={[
      { name: "username", label: "Имя пользователя" }, { name: "displayName", label: "Отображаемое имя", required: false },
      { name: "contactEmail", label: "Контактная почта", type: "email", required: false },
      { name: "role", label: "Роль", options: ["SUPPORT", "ADMIN", "OWNER"] },
      { name: "temporaryPassword", label: "Временный пароль (действует 24 часа)", type: "password" },
    ]} />;
}
export function UserCreate(options: CreateActionOptions = {}) {
  return <Action {...options} retainWhileActive title="Создать заявку на регистрацию" operation="user.create" permission="users:create" target="new" version={0}
    fields={[{ name: "email", label: "Электронная почта", type: "email" }]} />;
}
export function CustomerCredentials({ row }: { row: Row }) {
  const allowed = useCan("users:write");
  const access = row.access as { hasPassword: boolean; passwordRecoveryRequired?: boolean; mailAvailable: boolean; emailResetEligible: boolean } | undefined;
  if (!allowed || !access) return null;
  const providers = (row.identities as { provider: string }[] | undefined) ?? [];
  const methods = [
    ...(access.hasPassword ? ["Email и пароль"] : []),
    ...(providers.some(credential => credential.provider === "TELEGRAM") ? ["Telegram"] : []),
    ...(providers.some(credential => credential.provider === "GOOGLE") ? ["Google"] : []),
  ];
  const target = { target: row.id, context: String(row.email ?? row.id), version: String(row.version), permission: "users:write" };
  return <section className="admin-customer-credentials">
    <h3>Управление доступом</h3>
    <p>Способы входа: {methods.join(", ") || "нет подключённых способов"}.</p>
    {access.passwordRecoveryRequired && <p>Требуется восстановление пароля клиента.</p>}
    {access.hasPassword || access.passwordRecoveryRequired ? <>
      <p>Установка нового пароля завершит все сессии клиента и отменит прежние ссылки сброса.</p>
      <Action {...target} title="Установить новый пароль" operation="user.password.set"
        fields={[{ name: "password", label: "Новый постоянный пароль", type: "password" }]} />
      {access.mailAvailable && access.emailResetEligible
        ? <Action {...target} title="Отправить письмо для сброса пароля" operation="user.password.send_reset" />
        : <p>{!access.mailAvailable ? "Письмо для сброса недоступно: почтовая отправка отключена."
          : "Для отправки письма нужен подтверждённый email и доступный вход в аккаунт."}</p>}
    </> : <p>У клиента нет пароля. Вход и восстановление выполняются через привязанный способ входа.</p>}
  </section>;
}
export function StaffActions({ row }: { row: Row }) {
  const version = String(row.version);
  const current = useSession()!.user.id;
  const context = String(row.username ?? row.id);
  const identity = { permission: "staff:write", target: row.id, version, context, retainWhileActive: true };
  const allowed = useCan("staff:write");
  const audit = useCan("audit:read");
  const mutable = row.version !== null && row.status !== "DEACTIVATED" && row.status !== "ARCHIVED";
  const other = row.id !== current && mutable;
  const [activeIds, setActiveIds] = useState<string[]>([]);
  const activity = useMemo(() => Object.fromEntries(["profile","role","password","totp","request","sessions","status","deactivate"].map(id => [id, (active: boolean) => {
    setActiveIds(previous => active === previous.includes(id) ? previous : active ? [...previous,id] : previous.filter(value => value !== id));
  }])), []);
  const locked = (...ids: string[]) => ids.some(id => activeIds.includes(id));
  return <>
    <nav className="admin-related-navigation" aria-label="Связанные разделы сотрудника">
      <h2>Разделы сотрудника</h2>
      <div className="admin-related-navigation-links">
        <Link className="mz-navigation-link" to={`/staff/${row.id}/sessions`}><SessionIcon size={20}/><span>Сеансы сотрудника</span><ArrowRightIcon size={16}/></Link>
        {audit && <>
          <Link className="mz-navigation-link" to={`/audit?actorId=${row.id}`}><LogListIcon size={20}/><span>Действия сотрудника</span><ArrowRightIcon size={16}/></Link>
          <Link className="mz-navigation-link" to={`/audit?entityId=${row.id}`}><HistoryIcon size={20}/><span>История учётной записи</span><ArrowRightIcon size={16}/></Link>
        </>}
        <Link className="mz-navigation-link" to={`/staff/${row.id}/passkeys`}><FingerprintIcon size={20}/><span>Ключи сотрудника</span><ArrowRightIcon size={16}/></Link>
        <Link className="mz-navigation-link" to={`/staff/${row.id}/resets`}><ShieldIcon size={20}/><span>Заявки на сброс TOTP</span><ArrowRightIcon size={16}/></Link>
      </div>
    </nav>
    {allowed && row.id !== current && row.status === "DEACTIVATED" && <section className="admin-list-results" aria-label="Управление деактивированной учётной записью">
      <h2>Управление учётной записью</h2>
      <p className="admin-meta">Доступ закрыт. Можно переместить сотрудника в архив или восстановить доступ с новым временным паролем.</p>
      <Action {...identity} title="Переместить в архив" operation="staff.archive" />
      <Action {...identity} title="Восстановить сотрудника" operation="staff.restore"
        fields={[{ name: "temporaryPassword", label: "Новый временный пароль (24 часа)", type: "password" }]} />
    </section>}
    {allowed && row.id !== current && row.status === "ARCHIVED" && <section className="admin-list-results" aria-label="Управление архивной учётной записью">
      <h2>Управление архивом</h2>
      <p className="admin-meta">Возврат из архива не восстанавливает доступ. Сотрудник останется деактивированным.</p>
      <Action {...identity} title="Вернуть из архива без доступа" operation="staff.unarchive" />
    </section>}
    {allowed && mutable && <Disclosure variant="group" label="Учётная запись" description="Профиль и роль" icon={UserIcon} lockedOpen={locked("profile","role")}>
      <Action {...identity} title="Изменить профиль сотрудника и завершить сессии" operation="staff.profile" onActivityChange={activity.profile}
        fields={[
          { name: "username", label: "Имя пользователя", value: context },
          { name: "displayName", label: "Отображаемое имя", value: String(row.displayName ?? ""), required: false, clearable: true },
          { name: "contactEmail", label: "Контактная почта", type: "email", value: String(row.email ?? ""), required: false, clearable: true },
        ]} />
      {other && <Action {...identity} title="Изменить роль и завершить сессии" operation="staff.role" onActivityChange={activity.role}
        fields={[{ name: "role", label: "Роль", options: ["SUPPORT", "ADMIN", "OWNER"], value: String(row.role) }]} />}
    </Disclosure>}
    {allowed && other && <>
      <Disclosure variant="group" label="Авторизация" description="Пароль и двухфакторная защита" icon={KeyRoundIcon} lockedOpen={locked("password","totp","request")}>
        <Action {...identity} title="Назначить временный пароль и завершить сессии" operation="staff.password.reset" onActivityChange={activity.password}
          fields={[{ name: "temporaryPassword", label: "Временный пароль (действует 24 часа)", type: "password" }]} />
        <Action {...identity} title="Сбросить TOTP и завершить сессии" operation="staff.totp.reset" onActivityChange={activity.totp} />
        {row.status === "ACTIVE" && <Action {...identity} title="Запросить сброс TOTP с вторым подтверждением" operation="staff.totp.request" onActivityChange={activity.request}
          fields={[{ name: "recoveryCaseId", label: "ID подтверждённого дела восстановления" }]} />}
      </Disclosure>
      <Disclosure variant="group" label="Контроль доступа" description="Состояние аккаунта и сеансы" icon={ShieldIcon} lockedOpen={locked("sessions","status","deactivate")}>
        <Action {...identity} title="Завершить все сессии сотрудника" operation="staff.sessions.revoke" onActivityChange={activity.sessions} />
        <Action {...identity} title={row.status === "BLOCKED" ? "Разблокировать сотрудника" : "Заблокировать сотрудника и завершить сессии"}
          operation="staff.status" payload={{ status: row.status === "BLOCKED" ? "ACTIVE" : "BLOCKED" }} onActivityChange={activity.status} />
        <Action {...identity} title="Деактивировать сотрудника и завершить сессии" operation="staff.status" payload={{ status: "DEACTIVATED" }} onActivityChange={activity.deactivate} />
      </Disclosure>
    </>}
  </>;
}
export function RegistrationReview({ row }: { row: Row }) {
  const target = `${row.email} · ${shortReference(row.id)} · ${adminTime(row.createdAt, "audit")}`;
  const warning = "Если выбрана чужая заявка, доступ получит человек, который задал её пароль. Активация не подтверждает владение почтой.";
  return <>
    <Action title={`Подтвердить ${row.email}`} operation="user.registration.activate" permission="users:write"
      target={row.id} context={String(row.email)} version={String(row.version)}
      fields={[{ name: "registrationReference", label: "Номер заявки, показанный клиенту при регистрации" }]} />
    {typeof row.activationPolicyVersion === "number" && row.multipleClaims === false &&
      <Action key={row.activationPolicyVersion} title={`Без номера · ${row.email}`} operation="user.registration.activate"
        permission="users:write" target={row.id} context={target + ". " + warning} version={String(row.version)}
        payload={{ activationPolicyVersion: row.activationPolicyVersion }}
        fields={[{ name: "independentlyVerified", type: "checkbox", label: "Независимая проверка" }]}
        renderFields={pending => <>
          <p>Выбранная заявка · {target}</p>
          <Feedback tone="attention">{warning}</Feedback>
          <Checkbox name="independentlyVerified" required disabled={pending}>
            Я проверил личность заявителя по независимому каналу и убедился, что это его заявка.
          </Checkbox>
        </>} />}
  </>;
}

export function Settings({ integrations }: { integrations?: Record<string, unknown> }) {
  const allowed = useCan("settings:write");
  return allowed ? <SettingsDetail integrations={integrations} /> : null;
}
function SettingsDetail({ integrations }: { integrations?: Record<string, unknown> }) {
  type Scope = { instance: string; origin: string; squads: string[] };
  const query = useAdmin<Row & { identityRules?: Rules; activationRules?: Activation; commercialCreation?: { enabled: boolean; instance?: string; origin?: string; squad?: string }; commercialReady?: boolean; legacyAdoption?: Scope & { mode?: string; interval?: string }; adoptionScope?: Scope }>("/operations/settings");
  const commercial = query.data?.commercialCreation;
  const canIssuePaid = useCan("commercial:write");
  const canAdopt = useCan("adoption:write");
  const canSetActivation = useCan("registration:policy");
  const relaxed = query.data?.allowActivationWithoutReference === true;
  const policy = query.data?.legacyAdoption;
  const scope = query.data?.adoptionScope ?? policy;
  const [category, setCategory] = useState("access");
  const categories: { value: string; label: string; icon: ComponentType<{ size?: number }> }[] = [
    { value: "access", label: "Регистрация", icon: UserPlusIcon },
    { value: "identity", label: "Имена MZT", icon: UsersIcon },
    { value: "subscription", label: "Доступ", icon: KeyIcon },
    { value: "operations", label: "Пороги предупреждений", icon: AlertTriangleIcon },
  ];
  return <section className="mz-card panel admin-settings"><h2>Настройки магазина</h2><RequestState state={query} />
    {query.data && !query.isError && <Tabs capsule label="Категории настроек" items={categories} value={category} onChange={setCategory}>
      {category === "identity" &&
      <section><h3>Идентификаторы пользователей</h3>
        <RecordFacts density="balanced" className="admin-settings-facts" items={[
          {key:"format",label:"Формат",value:"3–24 латинские буквы, цифры или подчёркивания"},
          {key:"unique",label:"Уникальность",value:"Без учёта регистра"},
          {key:"immutable",label:"Изменение",value:"После закрепления имя изменить нельзя"},
          {key:"prefix",label:"Префикс новых профилей",value:<><code>MZT_</code> · существующие профили сохраняют имя</>},
        ]}/>
        <Disclosure variant="compact" className="admin-source-diagnostic" label="Зарезервированные имена"><p>{MZT_RESERVED_NAMES.join(", ")} и префикс <code>MZT_</code>.</p></Disclosure>
      </section>}
      {category === "access" && <section><h3>Регистрация и авторизация</h3>
        <p>Правила относятся к созданию аккаунтов. Вход существующих клиентов сохраняется. Заявки по email подтверждает оператор.</p>
        <p className="admin-meta">Разрешение регистрации не включает провайдера, отключённого на VPS.</p>
        <RecordFacts density="balanced" className="admin-settings-facts" items={([
          ["registrationEnabled", "Новые аккаунты", null], ["emailRegistrationEnabled", "Email", "smtp"],
          ["telegramRegistrationEnabled", "Telegram", "telegram"], ["googleRegistrationEnabled", "Google", "google"],
        ] as const).map(([key, label, provider]) => ({key,label,value:<>
          <StatusView presentation={permissionPresentation(query.data?.[key])} />
          {provider && <small className="admin-meta">{provider === "smtp" ? "Почта: " : "Конфигурация: "}{integrations?.[provider] === "DISABLED" ? "отключена" : integrations?.[provider] === "CONFIGURED_UNVERIFIED" ? "настроена, не проверена" : "нет данных"}</small>}
        </>}))}/>
        <Action title="Изменить правила регистрации" operation="settings.registration" permission="settings:write"
          target="default" version={String(query.data.version)} fields={[
            { name: "registrationEnabled", label: "Разрешить новые регистрации", type: "checkbox", booleanControl: "switch", value: String(query.data.registrationEnabled !== false) },
            { name: "emailRegistrationEnabled", label: "Регистрация по email", type: "checkbox", booleanControl: "switch", value: String(query.data.emailRegistrationEnabled !== false) },
            { name: "telegramRegistrationEnabled", label: "Регистрация через Telegram", type: "checkbox", booleanControl: "switch", value: String(query.data.telegramRegistrationEnabled !== false) },
            { name: "googleRegistrationEnabled", label: "Регистрация через Google", type: "checkbox", booleanControl: "switch", value: String(query.data.googleRegistrationEnabled !== false) },
          ]} />
        {canSetActivation && query.data.identityRules && query.data.activationRules && <>
          <h3>Активация и способы входа</h3>
          <p>Правила изменения аккаунта не влияют на вход и регистрацию. Автоматическая активация по почте требует нового пароля из письма.</p>
          <Action key={"account-" + query.data.version} title="Настроить активацию и разрешения" operation="settings.account_policy"
            permission="registration:policy" target="default" version={String(query.data.version)} fields={[
              { name: "mode", label: "Активация", value: query.data.activationRules.mode, options: [
                { value: "MANUAL", label: "Вручную" }, { value: "AUTO", label: "Автоматически" }, { value: "HYBRID", label: "По способу регистрации" }] },
              ...(["email", "google", "telegram"] as const).map(name => ({ name, type: "checkbox" as const,
                label: "Автоматически в смешанном режиме · " + ({ email: "Почта", google: "Google", telegram: "Telegram" })[name],
                value: String(query.data?.activationRules?.[name]) })),
              ...capabilities.map(name => ({ name, type: "checkbox" as const, label: accountLabels[name], value: String(query.data?.identityRules?.[name]) })),
            ]}/>
        </>}
        <h3>Ручная активация по email</h3>
        <p>{relaxed ? "Можно подтвердить единственную заявку без номера после независимой проверки личности." : "Номер заявки обязателен."}</p>
        {canSetActivation && <Action key={String(query.data.version)} operation="settings.registration_activation" permission="registration:policy"
          title={relaxed ? "Вернуть обязательный номер" : "Разрешить активацию без номера"}
          target="default" version={String(query.data.version)} payload={{ allowActivationWithoutReference: !relaxed }}
          context={relaxed ? "Для каждой заявки потребуется номер." : "Оператор сможет подтвердить заявку без номера. Ошибка даст доступ владельцу чужого пароля."} />}
      </section>}
      {category === "subscription" && <section><h3>Выдача ссылок по умолчанию</h3>
        <StatusView presentation={permissionPresentation(query.data.subscriptionLinkAllowed)} />
        <Action title="Изменить политику доступа к ссылкам" operation="settings.subscription_link_policy"
        permission="settings:write" target="default" version={String(query.data.version)}
        fields={[{ name: "allowed", label: "Разрешить выдачу ссылок по умолчанию", type: "checkbox",
          value: String(query.data.subscriptionLinkAllowed === true) }]} /></section>}
      {category === "subscription" && canIssuePaid && <section>
        <h3>Автоматическая выдача после оплаты</h3>
        <StatusView presentation={permissionPresentation(!!commercial?.enabled)} />
        <p>Создание нового профиля требует подтверждённой оплаты и проверенных контактов. Продления используют действующую привязку.</p>
        {commercial?.enabled ? <>
          <p>Панель {commercial.instance} · {commercial.origin} · группа {commercial.squad}</p>
          <Action title="Отключить коммерческую выдачу" operation="settings.commercial_creation" permission="commercial:write"
            target="default" version={String(query.data.version)} payload={{ enabled: false }}/>
        </> : query.data.commercialReady && scope ? <>
          <p>Панель {scope.instance} · {scope.origin} · группа {scope.squads[0]}</p>
          <Action title="Включить коммерческую выдачу" operation="settings.commercial_creation" permission="commercial:write"
            target="default" version={String(query.data.version)}
            payload={{ enabled: true, instance: scope.instance, origin: scope.origin, squad: scope.squads[0]! }}
            fields={[{ name: "accepted", type: "checkbox", label: "Приёмка выполнена. Принимаю риск скрытых совпадений и конкурентного создания в панели" }]}/>
        </> : <p>Проверьте подключение, одну группу выдачи и разрешения записи доступа и контактов.</p>}
      </section>}
      {category === "subscription" && canAdopt && scope && <section>
        <h3>Принятие существующих профилей</h3>
        <StatusView presentation={permissionPresentation(!!policy && policy.mode !== "OFF")} />
        <p>Панель {scope.instance} · {scope.origin}</p>
        <p>Действующий режим · {policy?.mode ?? (policy ? "Прежнее разрешение по группам" : "По настройкам установки")}</p>
        <p>Адресный поиск использует подтверждённые контакты. Перед автоматическим принятием проверьте
          владельцев, дубли, видимость профилей и историю восстановления панели. Группы выдачи не ограничивают принятие.</p>
        <p>Отключение сохраняет уже принятые подписки.</p>
        <Action title="Настроить принятие профилей" operation="settings.legacy_adoption" permission="adoption:write"
          target="default" version={String(query.data.version)} payload={{ instance: scope.instance, origin: scope.origin }}
          fields={[
            { name: "mode", label: "Режим принятия", value: policy?.mode ?? "OFF", options: [
              { value: "OFF", label: "Выключено" }, { value: "MANUAL", label: "Подтверждать вручную" },
              { value: "AUTO", label: "Принимать однозначные совпадения" }] },
            { name: "interval", label: "Полная сверка", value: policy?.interval ?? "24", options: [
              ...["6","12","24","48"].map(value => ({ value, label: value + " ч" })), { value: "manual", label: "Только вручную" }] },
            { name: "checked", type: "checkbox", label: "Для AUTO подтверждаю проверку целостности и доверие к контактам панели с учётом ограничений API" },
          ]} />
      </section>}
      {category === "operations" && <section><h3>Пороги предупреждений</h3>
        <p>Определяют, когда задержка выдачи или платежа требует внимания. Не меняют интервалы повторов и срок подписки.</p>
        <RecordFacts density="balanced" className="admin-settings-facts" items={[
          {key:"fulfillment",label:"Выдача подписки",value:describeWarningSeconds(query.data.fulfillmentLagWarnSeconds),numeric:true},
          {key:"payment",label:"Проверка платежа",value:describeWarningSeconds(query.data.paymentLagWarnSeconds),numeric:true},
        ]}/>
        <Action title="Изменить пороги" operation="settings.update" permission="settings:write" target="default" version={String(query.data.version)}
          fields={[{ name: "fulfillmentLagWarnSeconds", label: "Задержка выдачи (сек)", type: "number", precision: { unit: "сек", icon: ClockIcon }, value: Number(query.data.fulfillmentLagWarnSeconds), min: 30, max: 86400, hint: "30–86 400 секунд. 900 секунд = 15 минут." },
            { name: "paymentLagWarnSeconds", label: "Задержка платежа (сек)", type: "number", precision: { unit: "сек", icon: ClockIcon }, value: Number(query.data.paymentLagWarnSeconds), min: 30, max: 86400, hint: "30–86 400 секунд. Точные секунды сохраняются." }]} /></section>}
    </Tabs>}
  </section>;
}
