import { mztNameSchema } from "@vpn/shared/mzt-name";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { request } from "../../api/client";
import { Button } from "../../components/Button/Button";
import { Field } from "../../components/Field/Field";
import { getErrorMessage } from "./errors";
import { Icon } from "@vpn/ui";
import { useMe } from "./queries";

export function NameField({ value, onChange, error, signedIn = false }: { value: string; onChange: (value: string) => void; error?: string; signedIn?: boolean }) {
  const [result, setResult] = useState<{ name: string; status: string }>();
  useEffect(() => {
    if (!mztNameSchema.safeParse(value).success) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      const endpoint = signedIn ? "/auth/me/name/availability" : "/auth/name/availability";
      void request<{ available: boolean; panel: string }>(endpoint, {
        method: "POST", body: { name: value }, signal: controller.signal,
      }).then(({ available, panel }) => {
        if (controller.signal.aborted) return;
        const status = !available ? "Имя уже занято" : panel === "NOT_CONFIGURED"
          ? "Имя свободно в магазине. Проверка на панели пока недоступна." : "Имя доступно";
        setResult({ name: value, status });
      }).catch(error => {
        if (!controller.signal.aborted) setResult({ name: value, status: getErrorMessage(error) });
      });
    }, 850);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [value, signedIn]);
  return <>
    <Field label="Имя" name="mztName" value={value} onChange={event => { setResult(undefined); onChange(event.target.value); }}
      placeholder="Укажите имя" autoCapitalize="none" autoCorrect="off" spellCheck={false}
      maxLength={24} error={error} hint="От 3 до 24 символов: латинские буквы, цифры и подчёркивания" />
    <p className="auth-name-lock"><Icon name="lock" size={14} />После сохранения имя изменить нельзя</p>
    <p className="auth-name-status mz-muted" role="status">{result?.name === value ? result.status : ""}</p>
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
    <Button type="submit" loading={save.isPending} disabled={!mztNameSchema.safeParse(name).success}>Сохранить имя</Button>
    {children}
  </form>;
}
