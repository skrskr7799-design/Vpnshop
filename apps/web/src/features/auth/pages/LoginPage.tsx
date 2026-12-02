import { zodResolver } from "@hookform/resolvers/zod";
import { loginSchema, type LoginInput } from "@vpn/shared";
import { useForm } from "react-hook-form";
import { Link, useLocation } from "react-router";
import { useProductConfig } from "../../../config";
import { Alert } from "../../../components/Alert/Alert";
import { AuthPage } from "../../../components/AuthPage/AuthPage";
import { Button } from "../../../components/Button/Button";
import { Field } from "../../../components/Field/Field";
import { OAuthButtons } from "../../../components/OAuthButtons/OAuthButtons";
import { useConsumedSearchParam } from "../../../hooks/useConsumedSearchParam";
import { PasswordField } from "../../../components/Field/PasswordField";
import { getErrorMessage, getMessageByCode } from "../errors";
import { authApi, logoutHidden, publishSessionEvent, setLogoutHidden } from "../api";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { useLogin } from "../queries";
import { getRedirectTarget } from "../redirect";
import { Icon, BrandOpening } from "@vpn/ui";
import { playEntry, readEntryMethod } from "../entry";

const RegisterPage = lazy(() => import("./RegisterPage").then(m => ({ default: m.RegisterPage })));

export function LoginPage() {
  const [opening, setOpening] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const openingController = useRef<AbortController>(null);
  useEffect(() => () => openingController.current?.abort(), []);
  const login = useLogin(async () => {
    const controller = new AbortController();
    openingController.current = controller;
    await playEntry(() => setOpening(true), controller.signal);
  });
  const [stage, setStage] = useState<"email" | "password" | "register">("email");
  const availability = useProductConfig().data?.availability;
  const [logoutPending, setLogoutPending] = useState(logoutHidden);
  const location = useLocation();
  // Ошибка внешнего входа приходит в адресной строке: /login?error=OAUTH_DENIED
  const oauthError = useConsumedSearchParam("error");
  const returnTo = getRedirectTarget(location.state);
  const {
    register,
    handleSubmit,
    getValues,
    trigger,
    resetField,
    setFocus,
    formState: { errors },
  } = useForm<LoginInput>({ resolver: zodResolver(loginSchema), defaultValues: { email: "", password: "" } });

  useEffect(() => {
    if (stage === "password") setFocus("password");
  }, [stage, setFocus]);

  if (stage === "register") return <Suspense fallback={<AuthPage title="Создать аккаунт"><p role="status">Загрузка…</p></AuthPage>}>
    <RegisterPage initialEmail={getValues("email")} onBack={() => setStage("password")} />
  </Suspense>;

  const emailFirst = readEntryMethod() === "email";
  const providers = !logoutPending && stage === "email" &&
    <OAuthButtons returnTo={returnTo === "/account" ? undefined : returnTo} placement={emailFirst ? "below" : "above"} />;
  return (
    <>{opening && <BrandOpening />}<div className="mz-entry-content" inert={opening}>
    <AuthPage title="Войти в кабинет">
      {!emailFirst && providers}
      {logoutPending && <Alert variant="error">
        Данные скрыты. Серверный выход ещё не подтверждён.
        <Button type="button" variant="secondary" onClick={() => void authApi.logout().then(() => {
          setLogoutHidden(false); setLogoutPending(false); publishSessionEvent("logout-confirmed");
        }).catch(() => {})}>Повторить выход</Button>
      </Alert>}
      <form className="auth-form auth-form--signin" noValidate onSubmit={event => {
        event.preventDefault();
        if (login.isPending || logoutPending) return;
        setAttempt(count => count + 1);
        if (stage === "email") {
          void trigger("email", { shouldFocus: true }).then(valid => { if (valid) setStage("password"); });
          return;
        }
        void handleSubmit(values => login.mutate(values, {
          onError: () => {
            setOpening(false);
          },
        }))(event);
      }}>
        {login.isError && <p className="auth-signin-error mz-form-shake" key={attempt} role="alert">{getErrorMessage(login.error)}</p>}
        {!login.isError && oauthError && <Alert variant="error">{getMessageByCode(oauthError)}</Alert>}
        <Field
          label="Электронная почта"
          icon="mail"
          placeholder=" "
          type="email"
          autoComplete="username"
          inputMode="email"
          autoCapitalize="none"
          spellCheck={false}
          readOnly={stage === "password"}
          error={errors.email?.message}
          {...register("email")}
        />
        {stage === "password" && <>
        <div className="auth-recovery"><button type="button" className="auth-text-button" disabled={login.isPending} onClick={() => {
          resetField("password"); login.reset(); setStage("email"); requestAnimationFrame(() => setFocus("email"));
        }}>Изменить почту</button></div>
        <PasswordField
          label="Пароль"
          icon="lock"
          placeholder=" "
          autoComplete="current-password"
          error={errors.password?.message}
          {...register("password")}
        />
        <div className="auth-recovery"><Link to="/forgot-password">Забыли пароль?</Link></div>
        {login.isError && getErrorMessage(login.error) === getMessageByCode("ACTIVATION_PENDING") &&
          <Link to="/activation">Подтверждение и активация</Link>}
        </>}
        <Button type="submit" disabled={logoutPending} loading={login.isPending}>
          {stage === "email" ? "Продолжить" : "Войти"} <Icon name="arrow" size={17} />
        </Button>
      </form>
      {emailFirst && providers}
      {availability?.maintenance && <p><Link to="/maintenance">Техническое обслуживание</Link></p>}
      {availability?.registration === false ? <p>Регистрация временно закрыта.</p> :
        stage === "password" && <p className="auth-links auth-links--register">Нет аккаунта?{" "}
          <button type="button" className="auth-text-button" disabled={login.isPending} onClick={() => {
            resetField("password"); login.reset(); setStage("register");
          }}>Зарегистрироваться</button>
        </p>}
    </AuthPage></div></>
  );
}
