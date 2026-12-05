import type { OAuthProviderId } from "@vpn/shared";
import googleIcon from "./google.svg?no-inline";
import telegramIcon from "./telegram.svg?no-inline";

// Preserve the existing artwork as cacheable, same-origin SVG assets.
// Disabled providers do not fetch their icons.
export function ProviderIcon({ provider }: { provider: OAuthProviderId }) {
  return <img className="oauth__icon" src={provider === "google" ? googleIcon : telegramIcon}
    alt="" aria-hidden="true" width={20} height={20} />;
}
