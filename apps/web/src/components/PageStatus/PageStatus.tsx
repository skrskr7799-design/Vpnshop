import { Button } from "../Button/Button";
import { ErrorSignal } from "@vpn/ui/error-signal";
import { OpeningMorph } from "@vpn/ui/opening";
import "@vpn/ui/opening/style.css";
import "./PageStatus.css";

type PageStatusProps = { kind: "loading" } | { kind: "error"; onRetry: () => void };

// Состояние всей страницы: загрузка или недоступный сервис
export function PageStatus(props: PageStatusProps) {
  if (props.kind === "loading") {
    return (
      <div className="page-status" role="status" aria-label="Загрузка">
        <OpeningMorph />
      </div>
    );
  }
  return (
    <div className="page-status page-status--error">
      <ErrorSignal appearance="block" presentation={{ kind: "availability", tone: "danger",
        title: "Не удалось проверить сеанс", description: "Не удалось связаться с сервером. Проверьте соединение и повторите." }}>
        <Button block={false} variant="secondary" onClick={props.onRetry}>Повторить</Button>
      </ErrorSignal>
    </div>
  );
}
