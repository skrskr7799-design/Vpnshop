import { BrandMark, SignatureScene } from "@vpn/ui";
import "@vpn/ui/genesis-focus/style.css";
import { Link, Outlet, useLocation } from "react-router";

export function AuthShell() {
  const { pathname, search } = useLocation();
  // Use the router location: consuming the error query via replaceState does not
  // restart the scene layout while the callback is being displayed.
  const oauthReturn = pathname === "/login" && Boolean(new URLSearchParams(search).get("error"));
  return <SignatureScene className={oauthReturn ? "auth-oauth-return" : undefined} mainId="auth-main" brand={<Link to="/" className="mz-brand-home"><BrandMark /></Link>}>
    <Outlet />
  </SignatureScene>;
}
