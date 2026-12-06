import { useEffect, useRef } from "react";
import { ErrorSignal } from "@vpn/ui/error-signal";
import { entryError } from "../entry-errors";
import { useConsumedSearchParam } from "../../../hooks/useConsumedSearchParam";
import { AuthPage } from "../../../components/AuthPage/AuthPage";
import { ButtonLink } from "../../../components/Button/ButtonLink";
import { Spinner } from "../../../components/Spinner/Spinner";
import { useVerifyEmail } from "../queries";

export function VerifyEmailPage() {
  const token = useConsumedSearchParam("token");
  const { mutate, isSuccess, isError, error } = useVerifyEmail();
  const started = useRef(false);

  useEffect(() => {
    // Токен одноразовый: StrictMode в dev не должен отправить его дважды
    if (!token || started.current) return;
    started.current = true;
    mutate({ token });
  }, [token, mutate]);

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
