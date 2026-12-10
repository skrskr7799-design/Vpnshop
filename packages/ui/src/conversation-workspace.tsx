import { useEffect, useRef, useState, type ReactNode } from "react";
import "./conversation-workspace.css";

/** The same breakpoint as the shared mobile account shell / command deck. */
const compactQuery = "(max-width: 819px)";
export function useCompactConversationWorkspace() {
  const [compact, setCompact] = useState(() => typeof window !== "undefined" && window.matchMedia(compactQuery).matches);
  useEffect(() => {
    const media = window.matchMedia(compactQuery);
    const update = () => setCompact(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return compact;
}

/** Layout only. Domain commands, data, drafts and paging remain with the caller.
 * Keep the composer and dock mounted across visibility changes and responsive widths. */
export function ConversationWorkspace({ compact, dockOpen, dockRegion, onCloseDock, header, conversation, composer, feedback, dock, children, className = "", conversationClassName = "" }: {
  compact: boolean; dockOpen: boolean; dockRegion: string; onCloseDock: () => void;
  header: ReactNode; conversation: ReactNode; composer: ReactNode; feedback?: ReactNode; dock: ReactNode;
  children?: ReactNode; className?: string; conversationClassName?: string;
}) {
  const root = useRef<HTMLElement>(null);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!compact || !viewport) return;
    let frame = 0;
    const resize = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const field = document.activeElement;
        if (!(field instanceof HTMLTextAreaElement) || !root.current?.contains(field) || Math.abs(viewport.scale - 1) >= .02 || window.innerHeight - viewport.height <= 130) return;
        const bounds = field.getBoundingClientRect();
        if (bounds.bottom > viewport.offsetTop + viewport.height - 8 || bounds.top < viewport.offsetTop) field.scrollIntoView({ block: "nearest", inline: "nearest" });
      });
    };
    viewport.addEventListener("resize", resize);
    return () => { cancelAnimationFrame(frame); viewport.removeEventListener("resize", resize); };
  }, [compact]);
  return <section ref={root} className={"mz-conversation-workspace " + className} data-compact={compact || undefined}
    data-dock-open={compact && dockOpen || undefined}
    onKeyDown={event => {
      if (!compact || !dockOpen || event.defaultPrevented || event.key !== "Escape" || (event.target instanceof Element && event.target.closest("dialog"))) return;
      event.stopPropagation();
      onCloseDock();
    }}>
    {header}
    <div className={"mz-conversation-workspace-messages " + conversationClassName}>{conversation}</div>
    <div className="mz-conversation-workspace-composer" hidden={compact && dockOpen}>{composer}</div>
    {feedback}
    <div className="mz-conversation-workspace-dock" id={dockRegion} hidden={compact && !dockOpen}>{dock}</div>
    {children}
  </section>;
}
