import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { LivingActionStatus, QuietSignal, EmptyState as LegacyEmptyState } from "./index";
import { ErrorSignal } from "./error-signal";
import { EmptyState } from "./empty-state";
import { executionPresentation } from "./actions/core";
import { Icon } from "./icons";
import { AlertCircleIcon, InfoIcon, CircleCheckIcon, LoadingIcon, SearchIcon, CircleXIcon, RefreshIcon, InboxIcon, AlertTriangleIcon, MonitorIcon, ShieldIcon } from "./atelier";

describe("Atelier final contextual exceptions",()=>{
  it.each([["acknowledged",InfoIcon],["verified",CircleCheckIcon],["working",LoadingIcon],["unknown",SearchIcon],["rejected",CircleXIcon],["conflict",RefreshIcon],["preflight-failed",AlertTriangleIcon],["ready",InfoIcon]] as const)("renders the exact %s phase glyph without changing copy or tone",(phase,Glyph)=>{
    const state={phase};
    const presentation=executionPresentation(state);
    const html=renderToStaticMarkup(<LivingActionStatus state={state}/>);
    expect(html).toContain(renderToStaticMarkup(<Glyph size={16}/>));
    expect(html).toContain(presentation.title);
    expect(html).toContain(presentation.description);
    expect(html).toContain('data-tone="'+presentation.tone+'"');
    expect(html).not.toContain("<button");
  });
  it("keeps external waiting and refresh warning separate from verified completion",()=>{
    const html=renderToStaticMarkup(<LivingActionStatus state={{phase:"external-waiting",refresh:"failed"}}/>);
    expect(html).toContain(renderToStaticMarkup(<Icon name="clock" size={16}/>));
    expect(html).toContain(renderToStaticMarkup(<AlertTriangleIcon size={16}/>));
    expect(html).not.toContain(renderToStaticMarkup(<CircleCheckIcon size={16}/>));
    expect(html).toContain("не создавая повторную команду");
  });
  it("preserves explicit icon precedence for neutral signal",()=>{
    expect(renderToStaticMarkup(<QuietSignal tone="neutral">Принято</QuietSignal>)).toContain(renderToStaticMarkup(<InfoIcon size={16}/>));
    const html=renderToStaticMarkup(<QuietSignal tone="neutral" icon={MonitorIcon}>Принято</QuietSignal>);
    expect(html).toContain(renderToStaticMarkup(<MonitorIcon size={16}/>));
    expect(html).not.toContain(renderToStaticMarkup(<InfoIcon size={16}/>));
  });
  it("distinguishes availability from unlink and retains earlier waiting branch",()=>{
    const props={title:"Недоступно",description:"Повторите",kind:"availability"};
    const html=renderToStaticMarkup(<ErrorSignal presentation={{...props,tone:"danger"}}/>);
    expect(html).toContain(renderToStaticMarkup(<AlertCircleIcon size={16}/>));
    expect(html).not.toContain(renderToStaticMarkup(<Icon name="unlink" size={16}/>));
    const waiting=renderToStaticMarkup(<ErrorSignal presentation={{...props,tone:"waiting"}}/>);
    expect(waiting).toContain(renderToStaticMarkup(<Icon name="clock" size={16}/>));
    expect(waiting).not.toContain(renderToStaticMarkup(<AlertCircleIcon size={16}/>));
    const auth=renderToStaticMarkup(<ErrorSignal presentation={{...props,kind:"authentication",tone:"working"}}/>);
    expect(auth).toContain(renderToStaticMarkup(<ShieldIcon size={16}/>));
  });
  it("uses Inbox only for default compact or legacy empty state, not explicit or regular illustrations",()=>{
    const glyph=renderToStaticMarkup(<InboxIcon size={22}/>);
    expect(renderToStaticMarkup(<LegacyEmptyState title="Нет записей"/>)).toContain(glyph);
    expect(renderToStaticMarkup(<EmptyState title="Нет записей"/>)).toContain(glyph);
    expect(renderToStaticMarkup(<EmptyState kind="quiet" density="compact" title="Нет записей"/>)).toContain(glyph);
    const explicit=renderToStaticMarkup(<EmptyState kind="quiet" density="compact" title="Нет устройств" icon={MonitorIcon}/>);
    expect(explicit).toContain(renderToStaticMarkup(<MonitorIcon size={22}/>));
    expect(explicit).not.toContain(glyph);
    const regular=renderToStaticMarkup(<EmptyState kind="quiet" title="Нет записей"/>);
    expect(regular).toContain("mz-empty-art");
    expect(regular).not.toContain(glyph);
    expect(renderToStaticMarkup(<EmptyState kind="search" density="compact" title="Нет совпадений"/>)).not.toContain(glyph);
  });
});
