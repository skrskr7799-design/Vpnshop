import { MailIcon, LockIcon, ArrowRightIcon } from "@vpn/ui/atelier";
import type { LoginInput } from "@vpn/shared/auth";
import { deferredLoginResolver } from "../login-validation";
import { useForm } from "react-hook-form";
import { Link, useLocation } from "react-router";
import { useProductConfig } from "../../../config";
import { Alert } from "../../../components/Alert/Alert";
import { AuthPage } from "../../../components/AuthPage/AuthPage";
import { AuthModeCapsule } from "../../../components/AuthPage/AuthModeCapsule";
import { Button } from "../../../components/Button/Button";
import { Field } from "../../../components/Field/Field";
import { OAuthButtons } from "../../../components/OAuthButtons/OAuthButtons";
import { useConsumedSearchParam } from "../../../hooks/useConsumedSearchParam";
import { PasswordField } from "../../../components/Field/PasswordField";
import { ApiError } from "../../../api/ApiError";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { useConfirmedLogin, useLogin, useLogout, useLogoutState } from "../queries";
import { getRedirectTarget } from "../redirect";
import { loginWithPasskey, usePasskeyCapability } from "../passkeys";
import { BrandOpening, passkeysSupported, PasskeyLoginButton } from "@vpn/ui";
import { playEntry, readEntryMethod } from "../entry";

const RegisterPage = lazy(() => import("./RegisterPage").then(m => ({ default: m.RegisterPage })));

const LoginIssue = lazy(() => import("../components/LoginIssue").then(
  m => ({ default: m.LoginIssue }),
  () => ({ default: () => <Alert variant="error">Не удалось загрузить подробности. Проверьте состояние входа.</Alert> }),
));
const PasskeyIssue = lazy(() => import("../components/LoginIssue").then(
  m => ({ default: m.PasskeyIssue }),
  () => ({ default: () => <Alert variant="error">Не удалось подтвердить вход. Проверьте его состояние.</Alert> }),
));

export function LoginPage() {
  const [opening, setOpening] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const openingController = useRef<AbortController>(null);
  useEffect(() => () => openingController.current?.abort(), []);
  const onEntry = async () => {
    const controller = new AbortController();
    openingController.current = controller;
    await playEntry(() => setOpening(true), controller.signal);
  };
  const login = useLogin(onEntry);
  const passkey = useConfirmedLogin<void>(onEntry, loginWithPasskey);
  const passkeysEnabled = usePasskeyCapability().data?.enabled;
  const [stage, setStage] = useState<"email" | "password" | "register">("email");
  const previousLoginStage = useRef<"email" | "password">("email");
  const [capsuleSlide, setCapsuleSlide] = useState(false);
  const availability = useProductConfig().data?.availability;
  const logoutState = useLogoutState();
  const logoutPending = logoutState !== "idle";
  const logout = useLogout();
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
  } = useForm<LoginInput>({ resolver: deferredLoginResolver, defaultValues: { email: "", password: "" } });

  useEffect(() => {
    if (stage === "password") setFocus("password");
  }, [stage, setFocus]);

  if (logoutPending) return <AuthPage title="Войти в кабинет">
    {logoutState === "pending" ? <Alert variant="info">Завершаем сеанс…</Alert> :
      <Alert variant="error">Не удалось завершить сеанс. Повторите попытку.
        <Button type="button" variant="secondary" onClick={() => logout.mutate()}>Повторить выход</Button>
      </Alert>}
  </AuthPage>;

  const backToLogin = () => {
    setCapsuleSlide(true);
    setStage(previousLoginStage.current);
  };

  if (stage === "register") return <Suspense fallback={<AuthPage title="Создать аккаунт"><p role="status">Загрузка…</p></AuthPage>}>
    <RegisterPage initialEmail={getValues("email")} onBack={backToLogin} />
  </Suspense>;

  const openRegistration = () => {
    if (availability?.registration === false || login.isPending || passkey.isPending || opening) return;
    previousLoginStage.current = stage;
    resetField("password");
    login.reset();
    passkey.reset();
    setCapsuleSlide(true);
    setStage("register");
  };

  const recentPasskey = readEntryMethod() === "passkey" && passkeysSupported();
  return (
    <>{opening && <BrandOpening />}<div className="mz-entry-content" inert={opening}>
    <AuthPage title="Войти в кабинет" modeControl={<AuthModeCapsule mode="login" onSwitch={openRegistration}
      disabled={availability?.registration === false || login.isPending || passkey.isPending || opening} slide={capsuleSlide} />}>
      <form className="auth-form auth-form--signin" data-mzt-focus="genesis" noValidate onSubmit={event => {
        event.preventDefault();
        if (login.isPending || passkey.isPending || logoutPending) return;
        setAttempt(count => count + 1);
        if (stage === "email") {
          void trigger("email", { shouldFocus: true }).then(valid => { if (valid) setStage(current => current === "email" ? "password" : current); });
          return;
        }
        void handleSubmit(values => login.mutate(values, {
          onError: () => {
            setOpening(false);
          },
        }))(event);
      }}>
        {login.isError && <Suspense fallback={<p role="status">Загрузка подробностей…</p>}><LoginIssue key={attempt} error={login.error} /></Suspense>}
        {!login.isError && oauthError === "ACTIVATION_PENDING" && <p>После подтверждения оператором войдите снова через тот же сервис.</p>}
        {!login.isError && oauthError && <Suspense fallback={<p role="status">Загрузка подробностей…</p>}><LoginIssue code={oauthError} /></Suspense>}
        <Field
          label="Электронная почта"
          icon={MailIcon}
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
          icon={LockIcon}
          placeholder=" "
          autoComplete="current-password"
          error={errors.password?.message}
          {...register("password")}
        />
        <div className="auth-recovery"><Link to="/forgot-password">Забыли пароль?</Link></div>
        {login.isError && login.error instanceof ApiError && login.error.code === "ACTIVATION_PENDING" &&
          <Link to="/activation">Подтверждение и активация</Link>}
        </>}
        <Button type="submit" disabled={logoutPending} loading={login.isPending}>
          {stage === "email" ? "Продолжить" : "Войти"} <ArrowRightIcon size={17} />
        </Button>
      </form>
      <OAuthButtons quick showProviders={stage === "email"} returnTo={returnTo === "/account" ? undefined : returnTo}
        passkey={passkeysEnabled ? <PasskeyLoginButton loading={passkey.isPending} recent={recentPasskey}
          disabled={login.isPending || !passkeysSupported()} onClick={() => passkey.mutate(undefined, { onError: () => setOpening(false) })}/> : undefined}/>

      {passkeysEnabled && !passkeysSupported() && <p className="mz-muted">Браузер не поддерживает вход с ключом доступа.</p>}
      {passkey.isError && <Suspense fallback={<p role="status">Загрузка подробностей…</p>}><PasskeyIssue error={passkey.error} /></Suspense>}
      {availability?.maintenance && <p><Link to="/maintenance">Техническое обслуживание</Link></p>}
      {availability?.registration === false && <p>Регистрация временно закрыта.</p>}
    </AuthPage></div></>
  );
}
