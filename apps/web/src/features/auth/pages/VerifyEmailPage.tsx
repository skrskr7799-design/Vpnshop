import { Button, FormField, PasswordInput } from "@vpn/ui";
import { useEffect, useRef, useState } from "react";
import { ErrorSignal } from "@vpn/ui/error-signal";
import { entryError } from "../entry-errors";
import { useConsumedSearchParam } from "../../../hooks/useConsumedSearchParam";
import { AuthPage } from "../../../components/AuthPage/AuthPage";
import { ButtonLink } from "../../../components/Button/ButtonLink";
import { Spinner } from "../../../components/Spinner/Spinner";
import { useVerifyEmail } from "../queries";

export function VerifyEmailPage() {
  const token = useConsumedSearchParam("token");
  const [mismatch, setMismatch] = useState(false);
  const [passwordStep, setPasswordStep] = useState(false);
  const { mutate, data, isSuccess, isPending, isError, error } = useVerifyEmail();
  const started = useRef(false);

  useEffect(() => {
    // Токен одноразовый: StrictMode в dev не должен отправить его дважды
    if (!token || started.current) return;
    started.current = true;
    mutate({ token });
  }, [token, mutate]);

  if (data?.activated) return <AuthPage title="Аккаунт активирован"><ButtonLink to="/login">Войти</ButtonLink></AuthPage>;
  if (data?.registrationReference) return <AuthPage title="Заявка ожидает активации"
    lead="Почта подтверждена. По текущим правилам требуется подтверждение оператора.">
    <p>Сообщите оператору новый номер заявки: <code>{data.registrationReference}</code>.</p>
    <ButtonLink to="/login">Вернуться ко входу</ButtonLink>
  </AuthPage>;
  if (token && (passwordStep || data?.passwordRequired)) return <AuthPage title="Задайте пароль" lead="Выберите свой пароль. Пароль из первоначальной заявки не будет использоваться.">
    <form className="mzt-form" onSubmit={event => {
      event.preventDefault();
      if (isPending) return;
      const values = new FormData(event.currentTarget);
      if (values.get("password") !== values.get("repeat")) return setMismatch(true);
      setPasswordStep(true);
      setMismatch(false);
      mutate({ token, password: String(values.get("password")) });
    }}>
      {isError && <ErrorSignal presentation={entryError(error, "verify")} appearance="edge" />}
      <label>Пароль<PasswordInput name="password" autoComplete="new-password" required minLength={12} maxLength={128}/></label>
      <FormField label="Повторите пароль" error={mismatch ? "Пароли не совпадают." : undefined}>{control =>
        <PasswordInput {...control} name="repeat" autoComplete="new-password" required onChange={() => setMismatch(false)}/>}</FormField>
      <Button type="submit" loading={isPending}>Продолжить</Button>
      {isError && <ButtonLink to="/login">Проверить состояние входа</ButtonLink>}
    </form>
  </AuthPage>;
  if (isSuccess) {
    return (
      <AuthPage title="Почта подтверждена" lead="Владение адресом подтверждено. Если вы подали заявку на регистрацию, дождитесь активации оператором.">
        <ButtonLink to="/account/security">Продолжить</ButtonLink>
      </AuthPage>
    );
  }

  if (isError || !token) {
    const presentation = token ? entryError(error, "verify") : null;
    return (
      <AuthPage title={presentation?.title ?? "Ссылка не работает"}>
        {presentation ? <ErrorSignal presentation={presentation} appearance="edge" /> : <p>Ссылка отсутствует. Запросите новую.</p>}
        {presentation?.outcome === "unknown" ? <ButtonLink to="/login">Проверить состояние входа</ButtonLink> :
          <ButtonLink to="/activation">Запросить подтверждение</ButtonLink>}
      </AuthPage>
    );
  }

  return (
    <AuthPage title="Подтверждаем почту">
      <Spinner />
    </AuthPage>
  );
}
