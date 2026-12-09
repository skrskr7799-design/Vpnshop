import { Icon } from "@vpn/ui";
import { UserPlusIcon } from "@vpn/ui/atelier";
import { Link, useLocation } from "react-router";

export type AuthMode = "login" | "register";

type Props = {
  mode: AuthMode;
  onSwitch?: () => void;
  disabled?: boolean;
  slide?: boolean;
};

const modes = [
  { mode: "login", label: "Вход", icon: "login" },
  { mode: "register", label: "Регистрация", icon: UserPlusIcon },
] as const;

// The active item is a current-page indicator, not a redundant action.
// Inline switching preserves LoginPage's form and redirect state; direct
// registration keeps the existing /login route and guest guard.
export function AuthModeCapsule({ mode, onSwitch, disabled = false, slide = false }: Props) {
  const { state } = useLocation();
  return (
    <nav className="auth-mode" aria-label="Режим авторизации" data-mode={mode} data-slide={slide || undefined}>
      {modes.map(item => {
        const content = <>{typeof item.icon === "string" ? <Icon name={item.icon} size={17} /> : <item.icon size={17}/> }<span>{item.label}</span></>;
        if (item.mode === mode) return <span key={item.mode} className="auth-mode__item" aria-current="page">{content}</span>;
        if (onSwitch || disabled) return <button key={item.mode} className="auth-mode__item" type="button"
          disabled={disabled} onClick={onSwitch}>{content}</button>;
        return <Link key={item.mode} className="auth-mode__item" to={item.mode === "login" ? "/login" : "/register"} state={state}>{content}</Link>;
      })}
    </nav>
  );
}
