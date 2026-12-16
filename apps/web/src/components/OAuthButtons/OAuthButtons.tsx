import { OAUTH_PROVIDERS } from "@vpn/shared/constants";
import { ActionRail } from "@vpn/ui";
import type { ReactNode } from "react";
import { OAUTH_LABELS, oauthStartUrl, useOAuthProviders } from "../../features/auth/oauth";
import { buttonClass } from "../Button/Button";
import { readEntryMethod } from "../../features/auth/entry";
import { useProductConfig } from "../../config";
import { ProviderIcon } from "./ProviderIcon";
import "./OAuthButtons.css";

// Кнопки входа через внешние сервисы. Показываются только для включённых на сервере.
export function OAuthButtons({ returnTo, placement = "below", registration = false, quick = false, showProviders = true, passkey }: {
  returnTo?: string; placement?: "above" | "below"; registration?: boolean; quick?: boolean; showProviders?: boolean; passkey?: ReactNode;
}) {
  const { data } = useOAuthProviders();
  const availability = useProductConfig().data?.availability;
  const enabled = OAUTH_PROVIDERS.filter(provider => data?.[provider] && (!registration ||
    (availability?.registrationMethods?.[provider] ?? availability?.registration) === true));
  const lastMethod = readEntryMethod();
  if (quick) {
    // Fixed order; remembered context is presentation only, not selection or authorization.
    const providers = showProviders ? (["telegram", "google"] as const).filter(provider => enabled.includes(provider)) : [];
    if (!passkey && providers.length === 0) return null;
    return <div className="oauth oauth--quick">
      <p className="oauth__divider">Быстрый вход</p>
      <div className="oauth__buttons"><ActionRail label="Быстрый вход">
        {passkey}
        {providers.map(provider => {
          const recent = provider === lastMethod;
          const label = "Войти через " + OAUTH_LABELS[provider];
          return <a key={provider} className={buttonClass("secondary", false)} data-last-method={recent || undefined}
            aria-label={label} aria-description={recent ? "Последний вход" : undefined} title={label + (recent ? " · Последний вход" : "")}
            href={oauthStartUrl(provider, returnTo)}><ProviderIcon provider={provider}/></a>;
        })}
      </ActionRail></div>
    </div>;
  }
  if ((lastMethod === "google" || lastMethod === "telegram") && enabled.includes(lastMethod)) {
    enabled.splice(enabled.indexOf(lastMethod), 1);
    enabled.unshift(lastMethod);
  }
  if (enabled.length === 0) return null;

  return (
    <div className="oauth">
      {placement === "below" && <p className="oauth__divider">или</p>}
      <div className="oauth__buttons">
        {enabled.map((provider) => (
          <a key={provider} className={buttonClass("secondary", true)} data-last-method={provider === lastMethod || undefined} href={oauthStartUrl(provider, returnTo)}>
            <ProviderIcon provider={provider} />
            {OAUTH_LABELS[provider]}
            {provider === lastMethod && <span className="oauth__recent">Последний вход</span>}
          </a>
        ))}
      </div>
      {placement === "above" && <p className="oauth__divider">или по почте</p>}
    </div>
  );
}
