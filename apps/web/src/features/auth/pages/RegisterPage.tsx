import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { Link } from "react-router";
import { useProductConfig } from "../../../config";
import { ProductLinks } from "../../../components/ProductLinks";
import { ErrorSignal } from "@vpn/ui/error-signal";
import { entryError } from "../entry-errors";
import { AuthPage } from "../../../components/AuthPage/AuthPage";
import { AuthModeCapsule } from "../../../components/AuthPage/AuthModeCapsule";
import { Button } from "../../../components/Button/Button";
import { ArrowLeftIcon } from "@vpn/ui/atelier";
import { Field } from "../../../components/Field/Field";
import { PasswordField } from "../../../components/Field/PasswordField";
import { OAuthButtons } from "../../../components/OAuthButtons/OAuthButtons";
import { NameField } from "../NameSelection";

import { useRegister } from "../queries";
import { registerFormSchema, type RegisterForm } from "../schemas";

export function RegisterPage({ initialEmail = "", onBack }: { initialEmail?: string; onBack?: () => void }) {
  const back = onBack
    ? <button type="button" className="auth-back" onClick={onBack}><ArrowLeftIcon size={16} />Вернуться ко входу</button>
    : <Link className="auth-back" to="/login"><ArrowLeftIcon size={16} />Вернуться ко входу</Link>;
  const registration = useRegister();
  const availability = useProductConfig().data?.availability;
  const {
    register,
    watch,
    setValue,
    handleSubmit,
    formState: { errors },
  } = useForm<RegisterForm>({
    resolver: zodResolver(registerFormSchema),
    defaultValues: { email: initialEmail, name: "", password: "", confirmPassword: "" },
  });

  if (registration.isSuccess) {
    return (
      <AuthPage
        title="Заявка на регистрацию"
        lead={registration.data.emailAvailable === false
          ? "Автоматические письма недоступны. Обратитесь к оператору магазина для ручной активации."
          : "Откройте ссылку в письме. Для автоматической активации задайте пароль, для ручной обратитесь к оператору."}
      >
        {registration.data.registrationReference && <p>При ручной проверке сообщите оператору номер заявки:
          {" "}<code>{registration.data.registrationReference}</code>.</p>}
        {registration.data.emailAvailable !== false &&
          <><p>Проверьте папку «Спам». Для созданного аккаунта <Link to="/activation">запросите подтверждение</Link>.</p><Button type="button" variant="secondary" onClick={() => registration.reset()}>Повторить регистрацию</Button></>}
        {back}
      </AuthPage>
    );
  }

  if (availability?.registration === false) return <AuthPage title="Регистрация закрыта"
    lead="Если у вас уже есть аккаунт, воспользуйтесь входом.">
    {back}<ProductLinks kind="support" />
  </AuthPage>;

  return (
    <AuthPage title="Создать аккаунт" modeControl={<AuthModeCapsule mode="register" onSwitch={onBack}
      disabled={registration.isPending} slide={Boolean(onBack)} />}>
      {availability?.registrationMethods?.email !== false && <form
        className="auth-form" data-mzt-focus="genesis"
        noValidate
        onSubmit={handleSubmit(({ email, password, name }) => registration.mutate({ email, password, name }))}
      >
        {registration.isError && <ErrorSignal presentation={entryError(registration.error, "register")} appearance="edge" />}
        <Field
          label="Электронная почта"
          type="email"
          autoComplete="email"
          inputMode="email"
          autoCapitalize="none"
          spellCheck={false}
          error={errors.email?.message}
          {...register("email")}
        />
        <NameField value={watch("name")} onChange={name => setValue("name", name, { shouldValidate: true })} error={errors.name?.message} />
        <PasswordField
          label="Пароль"
          autoComplete="new-password"
          hint="Не короче 12 символов"
          error={errors.password?.message}
          {...register("password")}
        />
        <PasswordField
          label="Повторите пароль"
          autoComplete="new-password"
          error={errors.confirmPassword?.message}
          {...register("confirmPassword")}
        />
        <Button type="submit" loading={registration.isPending}>
          Создать аккаунт
        </Button>
      </form>}
      <OAuthButtons registration />
      <ProductLinks kind="legal" />
    </AuthPage>
  );
}
