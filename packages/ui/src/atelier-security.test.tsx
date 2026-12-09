import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { PasskeyList, SecurePanel, SecureConfirmationDialog, EmptyState } from "./index";
import { ErrorSignal } from "./error-signal";
import { FingerprintIcon, ShieldLockIcon, MonitorIcon, ShieldIcon, CheckIcon } from "./atelier";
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
