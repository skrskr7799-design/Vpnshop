import { useEffect, useLayoutEffect, useRef, type MouseEvent } from "react";
import { Link, useLocation, useNavigationType } from "react-router";
import { PageHeader } from "@vpn/ui";
import { ArrowRightIcon } from "@vpn/ui/atelier";
import { motionPreference, parseMotionDuration } from "@vpn/ui/motion/policy";
import { headerProgress, spatialReturnTransform, spatialTransform, type SpatialOrigin } from "./spatial-presentation";
import "./spatial-orders.css";

let origin:SpatialOrigin|null=null;
let returning:SpatialOrigin|null=null;
const viewport=()=>({width:innerWidth,height:innerHeight});
function ticket(card:Element,id:string):SpatialOrigin {
  const {left,top,width,height}=card.getBoundingClientRect();
  return {id,rect:{left,top,width,height},...viewport(),created:performance.now()};
}
function play(card:HTMLElement,transform:string,direction:"open"|"close"){
  if(!motionPreference().allowed()||typeof card.animate!=="function")return;
  const style=getComputedStyle(card);
  const duration=parseMotionDuration(style.getPropertyValue("--mz-motion-spatial"));
  if(!duration||duration>500)return;
  let animation:Animation;
  try {
    animation=card.animate([{transform,transformOrigin:"0 0",opacity:.86},{transform:"none",transformOrigin:"0 0",opacity:1}],
      {duration,easing:style.getPropertyValue("--mz-motion-claude-spring").trim()||"ease-out"});
  } catch {return;}
  card.dataset.spatialMotion="running";
  card.dataset.spatialDirection=direction;
  const reduced=matchMedia("(prefers-reduced-motion: reduce)"),forced=matchMedia("(forced-colors: active)");
  const project=new MutationObserver(()=>{if(!motionPreference().allowed())stop();});
  function stop(){
    animation.cancel();
    delete card.dataset.spatialMotion;
    delete card.dataset.spatialDirection;
    for(const event of ["pointerdown","keydown","focusin","wheel","touchmove","resize","pagehide"])window.removeEventListener(event,stop,true);
    document.removeEventListener("visibilitychange",stop);
    reduced.removeEventListener("change",stop);forced.removeEventListener("change",stop);
    project.disconnect();animation.onfinish=null;
  }
  animation.onfinish=stop;
  for(const event of ["pointerdown","keydown","focusin","wheel","touchmove","resize","pagehide"])window.addEventListener(event,stop,{capture:true,passive:true});
  document.addEventListener("visibilitychange",stop);
  reduced.addEventListener("change",stop);forced.addEventListener("change",stop);
  project.observe(document.documentElement,{attributes:true,attributeFilter:["data-mzt-reduce-motion"]});
  return stop;
}

/** Native Link retains route, modified clicks, history and authorization. */
export function SpatialOrderLink({id,title}:{id:string;title:string}) {
  const link=useRef<HTMLAnchorElement>(null);
  const navigation=useNavigationType(),location=useLocation();
  useEffect(()=>{
    if(returning?.id!==id||location.pathname!=="/account/orders")return;
    const previous=returning;returning=null;
    const card=link.current?.closest<HTMLElement>(".mz-record-card");
    if(!card)return;
    const transform=spatialReturnTransform(previous,card.getBoundingClientRect(),id,viewport(),performance.now(),navigation);
    if(transform)return play(card,transform,"close");
  },[id,navigation,location.key,location.pathname]);
  function capture(event:MouseEvent<HTMLAnchorElement>){
    if(event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
    origin=null;returning=null;
    if(!motionPreference().allowed())return;
    const card=event.currentTarget.closest(".mz-record-card");
    if(card)origin=ticket(card,id);
  }
  return <Link ref={link} className="mzt-record-link" to={"/account/orders/"+id} aria-label={"Подробнее о заказе "+title}
    onClick={capture}>Подробнее <ArrowRightIcon size={16}/></Link>;
}
/** Actual authenticated destination panel (including its real content) moves
 * from measured origin. No clones, screenshots or delayed route. Cancel on input. */
export function useSpatialOrder(id:string,ready:boolean){
  const node=useRef<HTMLSpanElement>(null);
  const navigation=useNavigationType(),location=useLocation();
  const cardRef=useRef<HTMLElement|null>(null);
  useLayoutEffect(()=>{
    if(!ready)return;
    const card=node.current?.closest<HTMLElement>(".mzt-panel");
    if(!card)return;
    cardRef.current=card;
    return ()=>{
      if(card.isConnected && motionPreference().allowed())returning=ticket(card,id);
      cardRef.current=null;
    };
  },[id,ready]);
  useEffect(()=>{
    if(!ready)return;
    const previous=origin;origin=null;
    const card=cardRef.current;
    if(!previous||!card)return;
    const transform=spatialTransform(previous,card.getBoundingClientRect(),id,viewport(),performance.now(),navigation);
    if(transform)return play(card,transform,"open");
  },[id,ready,navigation,location.key]);
  return node;
}

/** One semantic heading; map the first 40px after the sentinel to the
 * original continuous scroll progress, without a React render per frame. */
export function OrdersPageHeader(){
  const marker=useRef<HTMLSpanElement>(null),header=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    const element=header.current;
    if(!element)return;
    const media=matchMedia("(max-width:819px)");
    let frame=0;
    const paint=()=>{
      frame=0;
      const raw=media.matches?headerProgress(marker.current?.getBoundingClientRect().top??0):0;
      const p=motionPreference().allowed()?raw:Number(raw>=1);
      element.style.setProperty("--header-progress",String(p));
      element.dataset.compact=String(p>=1);
    };
    const update=()=>{if(!frame)frame=requestAnimationFrame(paint);};
    const preference=motionPreference();
    paint();
    window.addEventListener("scroll",update,{passive:true});
    window.addEventListener("resize",update,{passive:true});
    media.addEventListener("change",update);
    preference.reduced.addEventListener("change",update);
    const project=new MutationObserver(update);
    project.observe(document.documentElement,{attributes:true,attributeFilter:["data-mzt-reduce-motion"]});
    return ()=>{
      cancelAnimationFrame(frame);window.removeEventListener("scroll",update);window.removeEventListener("resize",update);
      media.removeEventListener("change",update);preference.reduced.removeEventListener("change",update);project.disconnect();
    };
  },[]);
  return <><span ref={marker} className="mzt-spatial-header-marker" aria-hidden="true"/>
    <div ref={header} className="mzt-spatial-header" data-compact="false">
      <PageHeader title="Заказы" description="История покупок, оплаты и выдачи доступа."/>
    </div></>;
}
