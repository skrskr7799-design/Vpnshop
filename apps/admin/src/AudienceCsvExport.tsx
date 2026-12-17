import { useEffect, useRef, useState } from "react";
import { Button, QuietSignal, buttonClass } from "@vpn/ui";
import { ErrorSignal } from "@vpn/ui/error-signal";
import { adminError } from "./api";
import { readAudienceCsv } from "./audience-export";

type ExportState = { phase: "ready" } | { phase: "receiving" } | { phase: "prepared"; url: string } | { phase: "error"; error: unknown };

/** The server owns preview expiry, actor authorization and export audit.
 * A prepared Blob is not evidence of a file saved to disk. */
export function AudienceCsvExport({ id, count, expiresAt }: { id: string; count: number; expiresAt: string }) {
  const [state,setState] = useState<ExportState>({phase:"ready"});
  const active = useRef<AbortController|null>(null);
  const objectUrl = useRef<string|null>(null);
  useEffect(() => () => {
    active.current?.abort();
    active.current=null;
    if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
    objectUrl.current=null;
  }, []);
  const [expired,setExpired] = useState(false);
  useEffect(() => {
    const expire = () => {
      setExpired(true);
      active.current?.abort();
      if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
      objectUrl.current=null;
      setState({phase:"ready"});
    };
    const remaining = Date.parse(expiresAt)-Date.now();
    if (!Number.isFinite(remaining) || remaining<=0) { expire(); return; }
    setExpired(false);
    const timer = window.setTimeout(expire,Math.min(remaining,2147483647));
    return () => window.clearTimeout(timer);
  },[expiresAt]);
  async function prepare() {
    if (expired || !(Date.parse(expiresAt)>Date.now()) || active.current || objectUrl.current) return;
    const request = new AbortController();
    active.current=request;
    setState({phase:"receiving"});
    try {
      const response = await fetch("/api/segments/preview/"+encodeURIComponent(id)+"/export", {
        credentials:"same-origin",cache:"no-store",redirect:"error",signal:request.signal
      });
      const blob = await readAudienceCsv(response,count);
      if (request.signal.aborted || !(Date.parse(expiresAt)>Date.now())) return;
      const url=URL.createObjectURL(blob);
      objectUrl.current=url;
      setState({phase:"prepared",url});
    } catch (error) {
      if (!request.signal.aborted) setState({phase:"error",error});
    } finally { if (active.current===request) active.current=null; }
  }
  if (expired) return <p role="status">Срок предварительного списка истёк. Подготовьте новый список получателей.</p>;
  return <section aria-label="Экспорт аудитории">
    {state.phase==="prepared" ? <>
      <QuietSignal tone="success" title="CSV подготовлен" announce="status">Файл получен от сервера. Сохранение выполняет браузер.</QuietSignal>
      <a className={buttonClass("secondary")} href={state.url} download="audience.csv">Скачать CSV</a>
    </> : <>
      <Button variant="secondary" loading={state.phase==="receiving"} disabled={state.phase==="receiving"} onClick={() => void prepare()}>Подготовить CSV</Button>
      {state.phase==="receiving" && <QuietSignal tone="working" announce="status">Получаем CSV от сервера. Точный прогресс неизвестен.</QuietSignal>}
      {state.phase==="error" && <ErrorSignal presentation={adminError(state.error,"read")} appearance="edge"/>}
    </>}
  </section>;
}
