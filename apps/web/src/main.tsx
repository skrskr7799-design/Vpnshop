import "@vpn/ui/style.css";
import "@vpn/ui/motion/style.css";
import "@vpn/ui/fields/style.css";
import "./styles/global.css";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode, Suspense, lazy, useEffect, useState } from "react";
import { FormFeedback } from "@vpn/ui";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { App } from "./App";
import { motionDisabled } from "./features/auth/entry";
import { bindSessionExpiry } from "./features/auth/session";
import { configureZodMessages } from "./features/auth/zod-messages";

const StorefrontUpdate = lazy(() => import("./components/StorefrontUpdate").then(m => ({ default: m.StorefrontUpdate })));

// Updating the optional PWA must not compete with first-paint resources.
// The service worker never handles API requests; auth/session setup stays eager.
function DeferredStorefrontUpdate() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!import.meta.env.PROD || !window.isSecureContext || !("serviceWorker" in navigator)) return;
    const start = () => setReady(true);
    if (document.readyState === "complete") start();
    else window.addEventListener("load", start, { once: true });
    return () => window.removeEventListener("load", start);
  }, []);
  return ready ? <Suspense fallback={null}><StorefrontUpdate /></Suspense> : null;
}

configureZodMessages();
document.documentElement.toggleAttribute("data-mzt-reduce-motion", motionDisabled());

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1 } },
});
bindSessionExpiry(queryClient);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <FormFeedback />
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App />
        <DeferredStorefrontUpdate />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
