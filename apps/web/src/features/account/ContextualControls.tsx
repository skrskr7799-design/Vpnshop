import { useEffect, useRef, useState } from "react";
import { Button, Card, FormField, Input, buttonClass } from "@vpn/ui";
import { motionPreference } from "@vpn/ui/motion/policy";
import { Link } from "react-router";
import { formatInteger } from "@vpn/shared/format/number";
import { date } from "./account";
import { countdownText, deviceCapacity, revealedSecretText } from "./contextual-controls";
import "./contextual-controls.css";

/** Mount only inside the already authorized, time-limited ConnectionCard disclosure.
 * Masked values are not stored in an input, DOM attribute or aria label. */
export function SecretCopyField({ label,value }: { label:string; value:string }) {
  const [shown,setShown]=useState(false);
  const [count,setCount]=useState(0);
  const [feedback,setFeedback]=useState<"success"|"error"|null>(null);
  const [pending,setPending]=useState(false);
  const busy=useRef(false);
  const copyReset=useRef<ReturnType<typeof setTimeout>|null>(null);
  const mounted=useRef(false);
  function clearFeedback() {
    if (copyReset.current!==null) clearTimeout(copyReset.current);
    copyReset.current=null;
    setFeedback(null);
  }
  useEffect(()=>{
    mounted.current=true;
    return ()=>{
      mounted.current=false;
      if(copyReset.current!==null)clearTimeout(copyReset.current);
    };
  },[]);
  useEffect(()=>{
    if(!shown)return;
    const preference=motionPreference();
    if(!preference.allowed()){setCount(value.length);return;}
    const start=performance.now();
    let frame=0;
    // Original Claude cadence: three characters per 28 ms. Bound very long
    // URLs to 1.5 seconds and never animate before explicit authorization.
    const duration=Math.min(1500,Math.ceil(value.length/3)*28);
    const finish=()=>{cancelAnimationFrame(frame);setCount(value.length);};
    const step=(now:number)=>{
      if(!preference.allowed() || now-start>=duration){finish();return;}
      const next=duration<Math.ceil(value.length/3)*28
        ? Math.floor((now-start)/duration*value.length)
        : Math.floor((now-start)/28)*3;
      setCount(Math.min(value.length,next));
      frame=requestAnimationFrame(step);
    };
    const visibility=()=>{if(document.hidden)finish();};
    document.addEventListener("visibilitychange",visibility);
    preference.reduced.addEventListener("change",finish);
    frame=requestAnimationFrame(step);
    return ()=>{
      cancelAnimationFrame(frame);
      document.removeEventListener("visibilitychange",visibility);
      preference.reduced.removeEventListener("change",finish);
    };
  },[shown,value]);
  async function copy() {
    if(busy.current)return;
    busy.current=true;setPending(true);clearFeedback();
    try {
      await navigator.clipboard.writeText(value);
      if(!mounted.current)return;
      setFeedback("success");
      copyReset.current=setTimeout(()=>{
        copyReset.current=null;
        if(mounted.current)setFeedback(null);
      },1500);
    } catch {if(mounted.current)setFeedback("error");}
    finally {busy.current=false;if(mounted.current)setPending(false);}
  }
  const display=shown ? revealedSecretText(value,count) : "••••••••••••••••";
  return <div className="mzt-secret-copy">
    <FormField label={label}>{control=><div className="mzt-secret-rail">
      <Input {...control} readOnly value={display} spellCheck={false} autoComplete="off" aria-busy={shown && count<value.length || undefined}/>
      <Button variant="quiet" compact aria-label={shown ? "Скрыть текст ссылки" : "Показать текст ссылки"}
        aria-pressed={shown} onClick={()=>{
          setCount(0);setShown(!shown);clearFeedback();
        }}>{shown ? "Скрыть" : "Показать"}</Button>
      <Button variant="primary" compact className="mzt-secret-clipboard" data-copied={feedback==="success" || undefined}
        loading={pending} disabled={pending} onClick={()=>void copy()}>
        <span role="status">{feedback==="success" ? "Скопировано ✓" : "Копировать"}</span>
      </Button>
    </div>}</FormField>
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
      </> : limit===null ? null : <p className="mz-muted">{maximum===0 ? "Без ограничения" : "Доля использования лимита неизвестна"}</p>}
  </section>;
}

export function ExpiryReminder({ end,remainingMs,observedAt }: {end:string;remainingMs:number;observedAt:number}) {
  const [dismissed,setDismissed]=useState(false);
  const [seconds,setSeconds]=useState(Math.ceil(remainingMs/1000));
  useEffect(()=>{
    if(dismissed)return;
    // Display only: advance the last authoritative server observation by
    // monotonic elapsed time; never derive entitlement or price here.
    const start=performance.now();
    let timer:ReturnType<typeof setTimeout>|undefined;
    function stop(){if(timer!==undefined)clearTimeout(timer);timer=undefined;}
    function tick(){
      stop();
      const next=Math.max(0,Math.ceil((remainingMs-(performance.now()-start))/1000));
      setSeconds(next);
      if(next>0 && !document.hidden)timer=setTimeout(tick,1000);
    }
    function visibility(){if(document.hidden)stop();else tick();}
    tick();
    document.addEventListener("visibilitychange",visibility);
    return ()=>{stop();document.removeEventListener("visibilitychange",visibility);};
  },[remainingMs,observedAt,dismissed]);
  if(dismissed || seconds<=0)return null;
  return <div className="mzt-expiry-slot"><Card className="mzt-expiry-reminder" aria-label="Напоминание о продлении">
    <div className="mzt-expiry-copy"><div><h2>Подписка заканчивается</h2>
      <p className="mzt-expiry-clock" title={"До "+date(end)}>через {countdownText(seconds)}</p></div></div>
    <Link to="/account/plans?renewal=1" className={buttonClass("primary")}>Продлить</Link>
    <Button variant="quiet" compact className="mzt-expiry-dismiss" aria-label="Скрыть напоминание" title="Скрыть напоминание"
      onClick={()=>setDismissed(true)}>×</Button>
  </Card></div>;
}
