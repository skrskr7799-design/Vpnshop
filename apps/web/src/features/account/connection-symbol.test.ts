import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ConnectionSymbol } from "./connection-symbol";
import { LinkIcon, LockIcon, ClockIcon, HourglassIcon, AlertTriangleIcon } from "@vpn/ui/atelier";
describe("Atelier connection ring V12–V16",()=>{
  it.each([["ready",LinkIcon],["locked",LockIcon],["waiting",ClockIcon],["expired",HourglassIcon],["review",AlertTriangleIcon]] as const)("retains %s meaning, ring and exact Regular glyph",(state,Glyph)=>{
    const html=renderToStaticMarkup(createElement(ConnectionSymbol,{state}));
    expect(html).toContain('viewBox="0 0 48 48"');
    expect(html).toContain('data-state="'+state+'"');
    expect(html).toContain(renderToStaticMarkup(createElement("circle",{cx:24,cy:24,r:20,stroke:"var(--mz-control-border)",strokeWidth:1.2,strokeDasharray:state==="ready"?undefined:"3 4"})));
    expect(html).toContain(renderToStaticMarkup(createElement(Glyph,{size:32,focusable:"false"})));
    expect(html).toContain('aria-hidden="true"');
  });
});
