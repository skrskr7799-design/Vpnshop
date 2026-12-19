import { useRef, useState } from "react";
import { ActionRail, Button, Card, FormField, Input, buttonClass } from "@vpn/ui";
import { CopyIcon, ClockIcon } from "@vpn/ui/atelier";
import { Link } from "react-router";
import { formatInteger } from "@vpn/shared/format/number";
import { formatDuration } from "@vpn/shared/format/duration";
import { date } from "./account";
import { deviceCapacity } from "./contextual-controls";
import "./contextual-controls.css";

/** Mount only inside the already authorized, time-limited ConnectionCard disclosure.
 * Masked values are not stored in an input, DOM attribute or aria label. */
export function SecretCopyField({ label,value }: { label:string; value:string }) {
  const [shown,setShown]=useState(false);
  const [feedback,setFeedback]=useState<"success"|"error"|null>(null);
  const [pending,setPending]=useState(false);
  const busy=useRef(false);
  async function copy() {
    if (busy.current) return;
    busy.current=true;setPending(true);setFeedback(null);
    try { await navigator.clipboard.writeText(value);setFeedback("success"); }
    catch { setFeedback("error"); }
    finally { busy.current=false;setPending(false); }
  }
  return <div className="mzt-secret-copy">
    <FormField label={label}>{control=><Input {...control} readOnly value={shown ? value : "••••••••••••••••"}/>}</FormField>
    <ActionRail label="Действия со ссылкой" appearance="individual">
      <Button variant="secondary" aria-pressed={shown} onClick={()=>{setShown(!shown);setFeedback(null);}}>{shown ? "Скрыть текст ссылки" : "Показать текст ссылки"}</Button>
      <Button variant="secondary" loading={pending} disabled={pending} onClick={()=>void copy()}><CopyIcon size={16}/>Копировать</Button>
    </ActionRail>
    {feedback==="success" && <p role="status" className="mz-muted">Скопировано.</p>}
    {feedback==="error" && <p role="alert" className="mz-muted">Не удалось скопировать. Покажите текст ссылки и скопируйте вручную.</p>}
  </div>;
}

export function DeviceCapacity({ total,limit,stale }: {total:unknown;limit:unknown;stale:boolean}) {
  const {registered,maximum,measured,over,free}=deviceCapacity(total,limit,stale);
  const number=(value:number|null)=>value===null?"—":formatInteger(value)??"—";
  return <section className="mzt-device-capacity" aria-label="Лимит зарегистрированных устройств">
    <p>{number(registered)} {!maximum ? "зарегистрировано" : "из "+number(maximum)}</p>
    {stale ? <p className="mz-muted">Последние доступные данные. Обновите список.</p> :
      measured && registered!==null && maximum!==null ? <>
        {maximum<=12 ? <div className="mzt-device-limit" aria-hidden="true">
          {Array.from({length:maximum},(_,i)=><span key={i} data-occupied={i<registered || undefined}/>)}
        </div> : <meter className="mzt-device-meter" aria-label="Использование лимита регистраций" min={0} max={maximum} value={Math.min(registered,maximum)}/>}
        <p className="mz-muted">{over ? "Количество регистраций превышает лимит" : "Свободно мест: "+number(free)}</p>
      </> : <p className="mz-muted">{limit===null ? "Лимит по настройкам панели" : maximum===0 ? "Без ограничения" : "Доля использования лимита неизвестна"}</p>}
  </section>;
}

export function ExpiryReminder({ end,days }: {end:string;days:number}) {
  const [dismissed,setDismissed]=useState(false);
  if (dismissed) return null;
  return <Card className="mzt-expiry-reminder" aria-label="Напоминание о продлении">
    <div className="mzt-expiry-copy"><ClockIcon size={20}/><div><h2>Срок подписки подходит к концу</h2>
      <p className="mz-muted">Осталось {formatDuration(days,"day","compact")??"—"} · до {date(end)}</p></div></div>
    <ActionRail label="Напоминание о подписке" appearance="individual">
      <Link to="/account/plans?renewal=1" className={buttonClass("secondary")}>К продлению</Link>
      <Button variant="secondary" onClick={()=>setDismissed(true)}>Скрыть напоминание</Button>
    </ActionRail>
  </Card>;
}
