import { ErrorSignal } from "@vpn/ui/error-signal";
import { accountError } from "./errors";
import { Status } from "@vpn/ui/status";
import { noticeReadState } from "@vpn/ui/status/registry/notifications";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button, Card, Icon, PageHeader, Switch } from "@vpn/ui";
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
    <PageList<Notice> path="/me/notices" empty="Пока ничего нового" emptyIcon="bell" emptyDescription="Здесь будут появляться важные уведомления о подписке и новости MZT." render={notice => <>
      <div className="mzt-panel-heading"><h2>{notice.title}</h2><time dateTime={notice.createdAt}>{date(notice.createdAt)}</time></div>
      <Status registry={noticeReadState} value={notice.readAt ? "READ" : "UNREAD"} mode="compact" />
      {notice.marketing && <p className="mz-muted">Новости и предложения</p>}
      <p className="mzt-notice-text">{notice.body}</p>
      {!notice.readAt && <Button variant="secondary" disabled={read.isPending}
        loading={read.isPending && read.variables === notice.id} onClick={() => read.mutate(notice.id)}>
        <Icon name="check" size={17} />Отметить прочитанным
      </Button>}
    </>} />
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
      {embedded ? <h3 className="mzt-preference-heading" id="notice-preferences-title"><Icon name="bell" size={16}/>Уведомления</h3> : <h2 id="notice-preferences-title">Уведомления</h2>}
      <LoadState pending={preferences.isPending} error={preferences.error} retry={preferences.refetch} />
      {preferences.data && !preferences.isError && <Switch checked={preferences.data.marketing} disabled={consent.isPending}
        onChange={event => consent.mutate(event.target.checked)}>
        <span className="mzt-pref-copy"><strong>Новости и предложения</strong>
          <span className="mz-muted">Разрешить получение новостей и предложений в кабинете</span></span>
      </Switch>}
      <p className={embedded ? "mzt-preference-note mz-muted" : "mz-muted"}>{embedded && <Icon name="help" size={16}/>}<span>Важные уведомления о работе аккаунта и подписки приходят независимо от этой настройки.</span></p>
      {consent.isPending && <p role="status" className="mz-muted">Сохраняем настройку…</p>}
      {consent.isError && <ErrorSignal presentation={accountError(consent.error, "notice")} />}
    </Surface>;
}
