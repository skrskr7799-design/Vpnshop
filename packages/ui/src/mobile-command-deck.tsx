import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { Icon } from "./icons";
import { deckNavigation, type DeckGroup, type DeckLink, type DeckCloseReason } from "./mobile-command-deck-core";
export type { DeckGroup, DeckLink, DeckCloseReason } from "./mobile-command-deck-core";

export type MobileCommandDeckProps = {
  label: string;
  context: string;
  groups: readonly DeckGroup[];
  quickPaths: readonly string[];
  pathname: string;
  open: boolean;
  onOpenChange: (open: boolean, reason: DeckCloseReason) => void;
  /** SPA navigation, using the caller's existing router. */
  onNavigate: (path: string) => void;
  /** Caller retains ownership of authenticated profile, logout and permission semantics. */
  profile?: ReactNode;
};

/** One persistent frame; visual expansion is CSS, not a second sidebar or dialog.
 * Shell integration must make underlying workspace inert while open, maintain
 * route focus, and retain its keyboard/clearance behavior. */
export function MobileCommandDeck({ label, context, groups, quickPaths, pathname, open, onOpenChange, onNavigate, profile }: MobileCommandDeckProps) {
  const bodyId=useId(), headingId=useId();
  const host=useRef<HTMLDivElement>(null), heading=useRef<HTMLHeadingElement>(null), more=useRef<HTMLButtonElement>(null);
  const scroll=useRef<HTMLDivElement>(null), content=useRef<HTMLDivElement>(null);
  const wasOpen=useRef(false), restoreFocus=useRef(true), drag=useRef<{id:number;start:number}|null>(null);
  const suppressGripClick=useRef(false);
  const [edges,setEdges]=useState({top:false,bottom:false});
  const nav=deckNavigation(groups,quickPaths,pathname);
  const close=useCallback((reason:DeckCloseReason)=>{
    restoreFocus.current=reason!=="route"&&reason!=="desktop";
    onOpenChange(false,reason);
  },[onOpenChange]);
  const readEdges=useCallback(()=>{
    const node=scroll.current;
    if(!node)return;
    const top=node.scrollTop>1, bottom=node.scrollHeight-node.clientHeight-node.scrollTop>1;
    setEdges(old=>old.top===top&&old.bottom===bottom?old:{top,bottom});
  },[]);
  useLayoutEffect(()=>{
    if(open&&!wasOpen.current){
      restoreFocus.current=true;
      heading.current?.focus({preventScroll:true});
    }else if(!open&&wasOpen.current&&restoreFocus.current){
      if(more.current?.getClientRects().length)more.current.focus({preventScroll:true});
    }
    wasOpen.current=open;
  },[open]);
  useEffect(()=>{
    if(!open)return;
    const media=window.matchMedia("(min-width: 820px)");
    const resize=()=>{if(media.matches)close("desktop");};
    resize();
    media.addEventListener("change",resize);
    return ()=>media.removeEventListener("change",resize);
  },[open,close]);
  useEffect(()=>{
    if(!open)return;
    readEdges();
    const observer=new ResizeObserver(readEdges);
    if(scroll.current)observer.observe(scroll.current);
    if(content.current)observer.observe(content.current);
    return ()=>observer.disconnect();
  },[open,readEdges]);
  useEffect(()=>{
    if(!open)return;
    function focusables(){
      return Array.from(host.current?.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),[tabindex]:not([tabindex="-1"])')??[])
        .filter(node=>node.getClientRects().length&&!node.closest("[inert]")&&node.tabIndex>=0);
    }
    function keys(event:globalThis.KeyboardEvent){
      if(event.defaultPrevented||document.querySelector("dialog[open]"))return;
      if(event.key==="Escape"){event.preventDefault();close("escape");return;}
      if(event.key!=="Tab")return;
      const targets=focusables(),first=targets[0],last=targets.at(-1);
      if(!first||!last)return;
      const active=document.activeElement;
      if(!host.current?.contains(active)||active===heading.current){
        event.preventDefault();(event.shiftKey?last:first).focus();return;
      }
      if(event.shiftKey&&active===first){event.preventDefault();last.focus();}
      else if(!event.shiftKey&&active===last){event.preventDefault();first.focus();}
    }
    document.addEventListener("keydown",keys);
    return ()=>document.removeEventListener("keydown",keys);
  },[open,close]);
  function select(event:MouseEvent<HTMLAnchorElement>,link:DeckLink){
    // Keep the standard link behavior for modified clicks and opening new tabs.
    if(event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.altKey||event.shiftKey)return;
    event.preventDefault();
    if(open)close("route");
    onNavigate(link.path);
  }
  function startDrag(event:PointerEvent<HTMLButtonElement>){
    if(!event.isPrimary||event.button!==0)return;
    suppressGripClick.current=false;
    drag.current={id:event.pointerId,start:event.clientY};
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function endDrag(event:PointerEvent<HTMLButtonElement>){
    const start=drag.current;drag.current=null;
    if(start?.id===event.pointerId&&event.clientY-start.start>=44){suppressGripClick.current=true;close("gesture");}
  }
  const linkNode=(link:DeckLink,quick=false)=>{
    const Glyph=link.icon, current=nav.active?.path===link.path;
    const name=quick?link.quickLabel??link.label:link.label;
    return <a key={link.path} href={link.path}
      className={quick?"mz-deck-quick":"mz-deck-tile"} aria-current={current?"page":undefined}
      data-featured={quick&&!open&&current||undefined} aria-label={quick?name:undefined} title={quick?link.label:undefined}
      onClick={event=>select(event,link)}>{typeof Glyph==="string"?<Icon name={Glyph} size={quick?22:19}/>:<Glyph size={quick?22:19}/>}<span className={quick?"mz-deck-label":undefined} aria-hidden={quick||undefined}>{name}</span></a>;
  };
  return <div className="mz-command-deck-root" data-open={open}>
    <div className="mz-deck-veil" aria-hidden="true" onClick={()=>close("backdrop")}/>
    <div ref={host} className="mz-command-deck" role={open?"dialog":undefined} aria-modal={open||undefined}
      aria-labelledby={open?headingId:undefined} data-open={open}>
      <div id={bodyId} className="mz-deck-clip" inert={!open} aria-hidden={!open||undefined} data-top={edges.top} data-bottom={edges.bottom}>
        <div className="mz-deck-scroll" ref={scroll} onScroll={readEdges}>
          <button className="mz-deck-grip" type="button" aria-label="Свернуть навигацию"
            onPointerDown={startDrag} onPointerUp={endDrag} onPointerCancel={()=>{drag.current=null;}}
            onClick={()=>{if(suppressGripClick.current){suppressGripClick.current=false;return;}close("toggle");}}/>
          <div className="mz-deck-content" ref={content}>
            <div className="mz-deck-heading"><h2 id={headingId} ref={heading} tabIndex={-1}>Навигация</h2><span>{context}</span></div>
            <nav className="mz-deck-groups" aria-label={label}>
              {nav.groups.map((group,index)=><section key={group.title} className="mz-deck-group" style={{"--mz-deck-order":index} as CSSProperties}>
                <h3>{group.title}</h3><div className="mz-deck-tiles">{group.links.map(link=>linkNode(link))}</div>
              </section>)}
            </nav>
            {profile&&<div className="mz-deck-profile">{profile}</div>}
          </div>
        </div>
      </div>
      <nav className="mz-deck-bar" aria-label={"Быстрые разделы · "+label} style={{"--mz-deck-columns":nav.quick.length+1} as CSSProperties}>
        {nav.quick.map(link=>linkNode(link,true))}
        <button ref={more} className="mz-deck-quick mz-deck-more" type="button" aria-expanded={open} aria-controls={bodyId}
          data-current={nav.overflowActive||undefined} data-featured={open||nav.overflowActive||undefined}
          aria-label={open?"Закрыть":"Ещё"} aria-description={!open&&nav.overflowActive?nav.active?.label:undefined}
          title={!open&&nav.overflowActive?nav.active?.label:undefined}
          onClick={()=>open?close("toggle"):onOpenChange(true,"toggle")}>
          {/* Atelier regular endpoints: more-horizontal (5/12/19, y=12), x (6/18 diagonals), stroke 1.5.
              The same two diagonal paths grow from the outer dots; no icon replacement. */}
          <svg className="mz-deck-morph" aria-hidden="true" focusable="false" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <path className="mz-deck-morph-arm mz-deck-morph-arm--left" d="M6 6 18 18" pathLength="100"/>
            <path className="mz-deck-morph-center" d="M12 12H12.01"/>
            <path className="mz-deck-morph-arm mz-deck-morph-arm--right" d="M18 6 6 18" pathLength="100"/>
          </svg>
          <span className="mz-deck-label" aria-hidden="true">{open?"Закрыть":"Ещё"}</span>
        </button>
      </nav>
    </div>
  </div>;
}
