import { LockIcon } from "@vpn/ui/atelier";
import { mztNameSchema } from "@vpn/shared/mzt-name";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { request } from "../../api/client";
import { Button } from "../../components/Button/Button";
import { ErrorSignal } from "@vpn/ui/error-signal";
import { securityError, securityReadError } from "./security-errors";
import { FormField, LivingInput, type FieldFeedback } from "@vpn/ui";
import { useMe } from "./queries";

type NameCheck = { name: string; signedIn: boolean; state: "checking" | "available" | "taken" | "unavailable"; message?: string };

export function NameField({ value, onChange, error, signedIn = false }: { value: string; onChange: (value: string) => void; error?: string; signedIn?: boolean }) {
  const [result, setResult] = useState<NameCheck>();
  useEffect(() => {
    if (!mztNameSchema.safeParse(value).success) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setResult({ name: value, signedIn, state: "checking" });
      const endpoint = signedIn ? "/auth/me/name/availability" : "/auth/name/availability";
      void request<unknown>(endpoint, {
        method: "POST", body: { name: value }, signal: controller.signal,
      }).then(response => {
        if (controller.signal.aborted) return;
        if (!response || typeof response !== "object" || !("available" in response) || typeof response.available !== "boolean") {
          setResult({ name: value, signedIn, state: "unavailable", message: "Не удалось проверить доступность имени" });
          return;
        }
        setResult({ name: value, signedIn, state: response.available ? "available" : "taken" });
      }).catch(error => {
        if (!controller.signal.aborted) setResult({ name: value, signedIn, state: "unavailable", message: securityReadError(error).description });
      });
    }, 850);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [value, signedIn]);
  const current = result?.name === value && result.signedIn === signedIn ? result : undefined;
  const fieldError = error || (current?.state === "taken" ? "Имя уже занято" : undefined);
  const feedback: FieldFeedback | undefined = current?.state === "checking" ? { state: "checking", message: "Проверяем доступность имени…" } :
    current?.state === "available" ? { state: "confirmed", message: "Имя доступно" } :
    current?.state === "unavailable" ? { state: "unavailable", message: current.message || "Не удалось проверить доступность имени" } : undefined;
  return <>
    <FormField label="Имя" error={fieldError} feedback={feedback} keepHint reserveNote
      hint="От 3 до 24 символов: латинские буквы, цифры и подчёркивания">{field =>
      <LivingInput {...field} feedbackState={fieldError ? undefined : feedback?.state} name="mztName" value={value}
        onChange={event => { setResult(undefined); onChange(event.target.value); }}
        placeholder="Укажите имя" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={24} />
    }</FormField>
    <p className="auth-name-lock"><LockIcon size={14} />После сохранения имя изменить нельзя</p>
  </>;
}

export function NameSelection({ children }: { children?: ReactNode }) {
  const me = useMe();
  const [name, setName] = useState("");
  const save = useMutation({ mutationFn: () => request<{ name: string }>("/auth/me/name", { method: "POST", body: { name } }),
    onSuccess: () => me.refetch(),
  });
  return <form className="auth-form" data-mzt-focus="genesis" onSubmit={event => { event.preventDefault(); if (!save.isPending) save.mutate(); }}>
    <NameField value={name} onChange={setName} signedIn />
    {save.isError && <ErrorSignal presentation={securityError(save.error, "name")} />}
    <Button type="submit" loading={save.isPending} disabled={!mztNameSchema.safeParse(name).success}>Сохранить имя</Button>
    {children}
  </form>;
}
