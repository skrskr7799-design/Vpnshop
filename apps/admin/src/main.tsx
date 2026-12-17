import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { FormFeedback } from "@vpn/ui/form-feedback";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "@vpn/ui/style.css";
import "@vpn/ui/motion/style.css";
import "@vpn/ui/fields/style.css";
import "@vpn/ui/status/style.css";
import "./styles/global.css";

const queryClient = new QueryClient();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <FormFeedback />
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
);
