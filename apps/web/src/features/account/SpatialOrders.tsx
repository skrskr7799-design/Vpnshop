import { useEffect, useRef, useState, type MouseEvent } from "react";
import { Link, useLocation, useNavigationType } from "react-router";
import { PageHeader } from "@vpn/ui";
import { ArrowRightIcon } from "@vpn/ui/atelier";
import { motionPreference, parseMotionDuration } from "@vpn/ui/motion/policy";
import { spatialTransform, type SpatialOrigin } from "./spatial-presentation";
import "./spatial-orders.css";

let origin:SpatialOrigin|null=null;
const viewport=()=>({width:innerWidth,height:innerHeight});

/** Native Link owns navigation (including modified clicks and browser history). */
export function SpatialOrderLink({id,title}:{id:string;title:string}) {
  function capture(event:MouseEvent<HTMLAnchorElement>){
    if(event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
    origin=null;
    if(!motionPreference().allowed())return;
    const card=event.currentTarget.closest(".mz-record-card");
    if(!card)return;
    const {left,top,width,height}=card.getBoundingClientRect();
    const size=viewport();
    origin={id,rect:{left,top,width,height},...size,created:performance.now()};
  }
  return <Link className="mzt-record-link" to={`/account/orders/${id}`} aria-label={"Подробнее о заказе "+title}
    onClick={capture}>Подробнее <ArrowRightIcon size={16}/></Link>;
}
/** Animate only a decorative, non-interactive surface of the confirmed card.
 * Live contents, payment controls and focus geometry never transform. */
export function useSpatialOrder(id:string,ready:boolean){
  const node=useRef<HTMLSpanElement>(null);
  const navigation=useNavigationType(),location=useLocation();
  useEffect(()=>{
    if(!ready)return;
    const ticket=origin;
    origin=null;
    const surface=node.current;
    const card=surface?.closest<HTMLElement>(".mzt-panel");
    if(!ticket||!card||!surface||!motionPreference().allowed()||typeof surface.animate!=="function")return;
    const transform=spatialTransform(ticket,surface.getBoundingClientRect(),id,viewport(),performance.now(),navigation);
    const style=getComputedStyle(card);
    const duration=parseMotionDuration(style.getPropertyValue("--mz-motion-spatial"));
    if(!transform||!duration||duration>500)return;
    let animation:Animation;
    try {
      animation=surface.animate([{transform,transformOrigin:"0 0",opacity:.9},{transform:"none",transformOrigin:"0 0",opacity:0}],
        {duration,easing:style.getPropertyValue("--mz-motion-ease").trim()||"ease-out"});
    } catch {return;}
    card.dataset.spatialMotion="running";
    const reduced=matchMedia("(prefers-reduced-motion: reduce)"),forced=matchMedia("(forced-colors: active)");
    const project=new MutationObserver(()=>{if(!motionPreference().allowed())stop();});
    function stop(){
      animation.cancel();
      delete card!.dataset.spatialMotion;
      for(const event of ["pointerdown","keydown","focusin","wheel","touchmove","resize","pagehide"])window.removeEventListener(event,stop,true);
      document.removeEventListener("visibilitychange",stop);
      reduced.removeEventListener("change",stop);forced.removeEventListener("change",stop);
      project.disconnect();
      animation.onfinish=null;
    }
    animation.onfinish=stop;
    for(const event of ["pointerdown","keydown","focusin","wheel","touchmove","resize","pagehide"])window.addEventListener(event,stop,{capture:true,passive:true});
    document.addEventListener("visibilitychange",stop);
    reduced.addEventListener("change",stop);forced.addEventListener("change",stop);
    project.observe(document.documentElement,{attributes:true,attributeFilter:["data-mzt-reduce-motion"]});
    return stop;
  },[id,ready,navigation,location.key]);
  return node;
}

/** One actual heading. Its normal-flow slot never changes with compact state.
 * Native sticky positioning, threshold observation only, no scroll handler. */
export function OrdersPageHeader(){
  const marker=useRef<HTMLSpanElement>(null);
  const [compact,setCompact]=useState(false);
  useEffect(()=>{
    if(!marker.current||typeof IntersectionObserver==="undefined")return;
    const media=matchMedia("(max-width: 819px)");
    const observer=new IntersectionObserver(entries=>{
      const entry=entries[0];
      setCompact(Boolean(media.matches&&entry&&entry.boundingClientRect.bottom<=0));
    });
    const update=()=>{observer.disconnect();setCompact(false);if(media.matches&&marker.current)observer.observe(marker.current);};
    update();media.addEventListener("change",update);
    return ()=>{media.removeEventListener("change",update);observer.disconnect();};
  },[]);
  return <><span ref={marker} className="mzt-spatial-header-marker" aria-hidden="true"/>
    <div className="mzt-spatial-header" data-compact={compact}>
      <PageHeader title="Заказы" description="История покупок, оплаты и выдачи доступа."/>
    </div></>;
}
