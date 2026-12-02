import { mztNameSchema } from "@vpn/shared";
import { useMutation } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { request } from "../../api/client";
import { Button } from "../../components/Button/Button";
import { Field } from "../../components/Field/Field";
import { getErrorMessage } from "./errors";
import { useMe } from "./queries";

export function NameField({ value, onChange, error, signedIn = false }: { value: string; onChange: (value: string) => void; error?: string; signedIn?: boolean }) {
  const check = useMutation({ mutationFn: (name: string) => request<{ available: boolean; panel: string }>(signedIn ? "/auth/me/name/availability" : "/auth/name/availability", {
    method: "POST", body: { name },
  }) });
  const current = check.variables === value;
  return <>
    <Field label="Имя MZT" name="mztName" value={value} onChange={event => onChange(event.target.value)}
      autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={24} error={error}
      hint="3–24 латинские буквы, цифры или подчёркивания" />
    <p>Выбирайте имя внимательно. После регистрации изменить его будет невозможно.</p>
    <Button type="button" variant="secondary" disabled={!mztNameSchema.safeParse(value).success}
      loading={check.isPending} onClick={() => check.mutate(value)}>Проверить доступность имени</Button>
    {current && check.isError && <p role="alert">{getErrorMessage(check.error)}</p>}
    {current && check.data && <p role="status">{!check.data.available ? "Имя недоступно." :
      check.data.panel === "NOT_CONFIGURED" ? "Имя свободно в магазине. Проверка на панели пока недоступна." : "Имя доступно."}</p>}
  </>;
}

export function NameSelection({ children }: { children?: ReactNode }) {
  const me = useMe();
  const [name, setName] = useState("");
  const save = useMutation({ mutationFn: () => request<{ name: string }>("/auth/me/name", { method: "POST", body: { name } }),
    onSuccess: () => me.refetch(),
  });
  return <form className="auth-form" onSubmit={event => { event.preventDefault(); if (!save.isPending) save.mutate(); }}>
    <NameField value={name} onChange={setName} signedIn />
    {save.isError && <p role="alert">{getErrorMessage(save.error)}</p>}
    <Button type="submit" loading={save.isPending} disabled={!mztNameSchema.safeParse(name).success}>Продолжить</Button>
    {children}
  </form>;
}
