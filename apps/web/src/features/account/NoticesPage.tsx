import { BellIcon, InfoIcon, CheckIcon } from "@vpn/ui/atelier";
import { RecordCard } from "@vpn/ui/records";
import "@vpn/ui/records/style.css";
import { ErrorSignal } from "@vpn/ui/error-signal";
import { accountError } from "./errors";
import { Status } from "@vpn/ui/status";
import { noticeReadState } from "@vpn/ui/status/registry/notifications";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button, Card, PageHeader, Switch } from "@vpn/ui";
import { request } from "../../api/client";
import { date, LoadState, useOwner } from "./account";
import { PageList } from "./CommercePages";

type Notice = { id: string; title: string; body: string; createdAt: string; readAt: string | null; marketing?: boolean };

export function NoticesPage() {
  const cache = useQueryClient();
  const read = useMutation({
    mutationFn: (id: string) => request<void>(`/me/notices/${id}/read`, {
      method: "POST", idempotencyKey: crypto.randomUUID(),
    }),
    onSuccess: () => cache.invalidateQueries({ predicate: query => {
      const path = query.queryKey.at(-1);
      return query.queryKey[0] === "owner" && typeof path === "string" && path.startsWith("/me/notices");
    } }),
  });
  return <>
    <PageHeader title="Уведомления" />
    {read.isError && <ErrorSignal presentation={accountError(read.error, "notice")} />}
    <PageList<Notice> path="/me/notices" records empty="Пока ничего нового" emptyIcon="bell" emptyDescription="Здесь будут появляться важные уведомления о подписке и новости MZT." render={notice =>
      <RecordCard density="balanced" reference={<time dateTime={notice.createdAt}>{date(notice.createdAt)}</time>}
        status={<Status registry={noticeReadState} value={notice.readAt ? "READ" : "UNREAD"} mode="compact"/>}
        title={notice.title} icon={BellIcon} meta={notice.marketing ? "Новости и предложения" : undefined}
        body={<p className="mzt-notice-text">{notice.body}</p>}
        action={!notice.readAt ? <Button variant="secondary" disabled={read.isPending}
          loading={read.isPending && read.variables === notice.id} onClick={() => read.mutate(notice.id)}>
          <CheckIcon size={17} />Отметить прочитанным
        </Button> : undefined}
      />} />
  </>;
}

export function NoticePreferences({ embedded = false }: { embedded?: boolean } = {}) {
  const preferences = useOwner<{ marketing: boolean }>("/me/notices/preferences");
  const consent = useMutation({
    mutationFn: (marketing: boolean) => request<{ marketing: boolean }>("/me/notices/preferences", { method: "POST", body: { marketing } }),
    onSuccess: () => preferences.refetch(),
  });
  const Surface = embedded ? "section" : Card;
  return <Surface className={embedded ? "mzt-preference-section" : "mzt-panel"} aria-labelledby="notice-preferences-title">
      {embedded ? <h3 className="mzt-preference-heading" id="notice-preferences-title"><BellIcon size={16}/>Уведомления</h3> : <h2 id="notice-preferences-title">Уведомления</h2>}
      <LoadState pending={preferences.isPending} error={preferences.error} retry={preferences.refetch} />
      {preferences.data && !preferences.isError && <Switch appearance="capsule" checked={preferences.data.marketing} disabled={consent.isPending}
        onChange={event => consent.mutate(event.target.checked)}>
        <span className="mzt-pref-copy"><strong>Новости и предложения</strong>
          <span className="mz-muted">Разрешить получение новостей и предложений в кабинете</span></span>
      </Switch>}
      <p className={embedded ? "mzt-preference-note mz-muted" : "mz-muted"}>{embedded && <InfoIcon size={16}/>}<span>Важные уведомления о работе аккаунта и подписки приходят независимо от этой настройки.</span></p>
      {consent.isPending && <p role="status" className="mz-muted">Сохраняем настройку…</p>}
      {consent.isError && <ErrorSignal presentation={accountError(consent.error, "notice")} />}
    </Surface>;
}
