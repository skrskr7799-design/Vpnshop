import { Navigate } from "react-router";
import { Skeleton } from "@vpn/ui";
import { useProductConfig } from "../config";
import { AuthPage } from "../components/AuthPage/AuthPage";
import { ButtonLink } from "../components/Button/ButtonLink";
import { ProductLinks } from "../components/ProductLinks";

export function MaintenancePage() {
  const { data, isPending } = useProductConfig();
  if (isPending) return <Skeleton />;
  if (data && !data.availability.maintenance) return <Navigate to="/account" replace />;
  return <AuthPage title="Техническое обслуживание"
    lead="Новые регистрации, покупки и обращения временно приостановлены. Действующие заказы и обращения доступны в кабинете.">
    <ButtonLink to="/account">Открыть кабинет</ButtonLink><ProductLinks kind="support" />
  </AuthPage>;
}
