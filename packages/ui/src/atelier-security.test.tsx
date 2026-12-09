import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { PasskeyList, SecurePanel, SecureConfirmationDialog, EmptyState } from "./index";
import { ErrorSignal } from "./error-signal";
import { SecuritySymbol, type SecuritySymbolState } from "./security-symbol";
import { FingerprintIcon, ShieldLockIcon, MonitorIcon, ShieldIcon, CheckIcon, ShieldCheckIcon, ShieldMinusIcon, ShieldAlertIcon, ShieldXIcon } from "./atelier";
describe("Atelier identity slots",()=>{
  it("uses biometric sign for a named passkey, not a statement about its authentication method",()=>{
    const html=renderToStaticMarkup(<PasskeyList items={[{id:"fixture",label:"Ключ",createdAt:"2026-01-01T00:00:00Z",lastUsedAt:null}]} onRename={()=>{}} onRemove={()=>{}}/>);
    expect(html).toContain(renderToStaticMarkup(<FingerprintIcon size={16}/>));
    expect(html).toContain("Отозвать");
  });
  it("uses a protected-operation shield and retains explicit header priority",()=>{
    expect(renderToStaticMarkup(<SecurePanel>Проверка</SecurePanel>)).toContain(renderToStaticMarkup(<ShieldLockIcon size={22}/>));
    expect(renderToStaticMarkup(<SecureConfirmationDialog open title="Проверка" onClose={()=>{}}>Данные</SecureConfirmationDialog>)).toContain(renderToStaticMarkup(<ShieldLockIcon size={22}/>));
    expect(renderToStaticMarkup(<SecureConfirmationDialog open title="Проверка" onClose={()=>{}} headerIcon={CheckIcon}>Данные</SecureConfirmationDialog>)).toContain(renderToStaticMarkup(<CheckIcon size={22}/>));
  });
  it("keeps the explicit empty session glyph and working authentication meaning",()=>{
    expect(renderToStaticMarkup(<EmptyState title="Активных сеансов нет" icon={MonitorIcon}/>)).toContain(renderToStaticMarkup(<MonitorIcon size={22}/>));
    expect(renderToStaticMarkup(<ErrorSignal presentation={{title:"Проверка",description:"Проверяем полномочия",kind:"authentication",tone:"working"}}/>)).toContain(renderToStaticMarkup(<ShieldIcon size={16}/>));
  });
});

describe("Atelier security ring compositions K29–K32",()=>{
  const states=["connected","empty","attention","unknown","neutral","revoked"] as const satisfies readonly SecuritySymbolState[];
  const shields=[ShieldCheckIcon,ShieldMinusIcon,ShieldAlertIcon,ShieldMinusIcon,ShieldMinusIcon,ShieldXIcon] as const;
  for(const [i,state] of states.entries()){
    for(const kind of ["methods","2fa"] as const){
      it(kind+" retains the approved "+state+" shield and original ring",()=>{
        const html=renderToStaticMarkup(<SecuritySymbol kind={kind} state={state}/>);
        const Glyph=shields[i]!;
        expect(html).toContain(renderToStaticMarkup(<Glyph size={50} focusable="false"/>));
        expect(html).toContain('viewBox="0 0 64 64"');
        expect(html).toContain('data-security-state="'+state+'"');
        expect(html).toContain(renderToStaticMarkup(<circle cx="32" cy="32" r="29" stroke="var(--mz-control-border)" strokeWidth="1" strokeDasharray={state==="unknown"?"3 5":undefined}/>));
        expect(html.includes('stroke-dasharray="4 4"')).toBe(state==="empty"||state==="unknown");
        if(state!=="connected")expect(html).not.toContain(renderToStaticMarkup(<ShieldCheckIcon size={50} focusable="false"/>));
      });
    }
    it("passkey remains biometric for "+state,()=>{
      const html=renderToStaticMarkup(<SecuritySymbol kind="passkey" state={state}/>);
      expect(html).toContain(renderToStaticMarkup(<FingerprintIcon size={48} focusable="false"/>));
      expect(html).toContain('data-security-state="'+state+'"');
      expect(html.includes('stroke-dasharray="3 5"')).toBe(state==="unknown");
    });
    it("sessions retains its original current indicator for "+state,()=>{
      const html=renderToStaticMarkup(<SecuritySymbol kind="sessions" state={state}/>);
      expect(html).toContain(renderToStaticMarkup(<MonitorIcon size={42} focusable="false"/>));
      expect(html.includes('r="4" fill="currentColor"')).toBe(state==="connected");
      expect(html.includes('d="M28 30h8"')).toBe(state!=="connected");
      expect(html.includes('stroke-dasharray="3 5"')).toBe(state==="unknown");
    });
  }
});
