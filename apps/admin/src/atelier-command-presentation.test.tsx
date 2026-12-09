import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { commandGlyph, commandPresentation } from "./command-presentation";
import { Disclosure, SecureConfirmationDialog, QuietSignal } from "@vpn/ui";
import { ErrorSignal } from "@vpn/ui/error-signal";
import { PlusIcon, EditIcon, CheckIcon, StopIcon, ArchiveIcon, RefreshIcon, PauseIcon, PlayIcon, SendIcon, XIcon, EyeIcon, TerminalSquareIcon, InfoIcon, AlertTriangleIcon, RefundIcon, CardIcon, CalendarClockIcon, CalendarPlusIcon, CalendarMinusIcon, MonitorIcon } from "@vpn/ui/atelier";

describe("Atelier contextual administrative actions",()=>{
  const cases = [
    ["plan.create", PlusIcon],
    ["segment.create", PlusIcon],
    ["plan.update", EditIcon],
    ["settings.update", EditIcon],
    ["staff.profile", EditIcon],
    ["plan.publish", CheckIcon],
    ["user.activate", CheckIcon],
    ["inventory.apply_candidates", CheckIcon],
    ["user.registration.activate", CheckIcon],
    ["plan.cancel_schedule", StopIcon],
    ["inventory.cancel", StopIcon],
    ["inventory.cancel_adoption", StopIcon],
    ["plan.retire_offer", ArchiveIcon],
    ["plan.retire", ArchiveIcon],
    ["segment.archive", ArchiveIcon],
    ["user.panel_access.recheck", RefreshIcon],
    ["user.panel_access.reset_budget", RefreshIcon],
    ["user.reconcile_access", RefreshIcon],
    ["order.reconcile", RefreshIcon],
    ["job.requeue", RefreshIcon],
    ["user.hold", PauseIcon],
    ["user.release_hold", PlayIcon],
    ["inventory.start", PlayIcon],
    ["user.notice.send", SendIcon],
    ["support.reply", SendIcon],
    ["audience.apply", SendIcon],
    ["user.registration.cancel", XIcon],
    ["audience.preview", EyeIcon],
    ["future.command", TerminalSquareIcon],
  ] as const;
  it.each(cases)("uses the reviewed named glyph for %s",(operation,Glyph)=>{
    expect(commandGlyph(operation)).toBe(Glyph);
    const html=renderToStaticMarkup(<Disclosure label="Операция" variant="action" {...commandPresentation(operation)} icon={commandGlyph(operation)} iconOnly>Форма</Disclosure>);
    expect(html).toContain(renderToStaticMarkup(<Glyph size={18}/>));
    expect(html).toContain('aria-label="Операция"');
    expect(html).toContain("<details");
  });
  it("uses the same glyph for the reviewed confirmation payload",()=>{
    const html=renderToStaticMarkup(<SecureConfirmationDialog open title="Остановить сверку" onClose={()=>{}} headerIcon={commandGlyph("inventory.cancel")} impact="critical">Проверка</SecureConfirmationDialog>);
    expect(html).toContain(renderToStaticMarkup(<StopIcon size={22}/>));
    expect(html).toContain("mz-confirmation--critical");
    expect(html).toContain("Остановить сверку");
  });
  it.each([
    ["audience.apply",{kind:"REVOKE_SESSIONS"},"out"],
    ["user.panel_access.request",{kind:"UNLINK_ONE"},"unlink"],
    ["user.panel_access.request",{kind:"ROTATE"},"key"],
    ["staff.totp.request",{},"shield"],
    ["support.action",{},"support"],
  ] as const)("leaves domain-specific %s for the approved later mapping",(operation,payload,legacy)=>{
    expect(commandGlyph(operation,payload)).toBe(legacy);
    expect(commandPresentation(operation,payload).icon).toBe(legacy);
  });
  it.each([
    ["refund.approve",{},RefundIcon,"money",false],
    ["refund.request",{},RefundIcon,"money",false],
    ["payment.case_review",{},CardIcon,"receipt",false],
    ["plan.schedule",{},CalendarClockIcon,"clock",false],
    ["subscription.compensate",{},CalendarPlusIcon,"clock",false],
    ["audience.apply",{kind:"COMPENSATE"},CalendarPlusIcon,"clock",false],
    ["subscription.change",{kind:"EXTEND"},CalendarPlusIcon,"plus",false],
    ["subscription.change",{kind:"SHORTEN"},CalendarMinusIcon,"minus",true],
    ["subscription.change",{kind:"DEVICE_LIMIT"},MonitorIcon,"monitor",false],
  ] as const)("renders contextual finance glyph %s with unchanged policy",(operation,payload,Glyph,legacy,danger)=>{
    expect(commandGlyph(operation,payload)).toBe(Glyph);
    expect(commandPresentation(operation,payload)).toEqual({icon:legacy,danger});
    expect(renderToStaticMarkup(<SecureConfirmationDialog open title="Проверить изменения" onClose={()=>{}} headerIcon={commandGlyph(operation,payload)}>Данные</SecureConfirmationDialog>)).toContain(renderToStaticMarkup(<Glyph size={22}/>));
  });
  it("keeps info default, explicit glyph priority and warning branches distinct",()=>{
    expect(renderToStaticMarkup(<QuietSignal tone="info">Принято</QuietSignal>)).toContain(renderToStaticMarkup(<InfoIcon size={16}/>));
    const explicit=renderToStaticMarkup(<QuietSignal tone="info" icon="lock">Ограничение</QuietSignal>);
    expect(explicit).not.toContain(renderToStaticMarkup(<InfoIcon size={16}/>));
    expect(renderToStaticMarkup(<ErrorSignal presentation={{title:"Предупреждение",description:"Проверьте",kind:"restriction",tone:"attention"}}/>)).toContain(renderToStaticMarkup(<AlertTriangleIcon size={16}/>));
    expect(renderToStaticMarkup(<ErrorSignal presentation={{title:"Недоступно",description:"Проверьте",kind:"availability",tone:"danger"}}/>)).not.toContain(renderToStaticMarkup(<AlertTriangleIcon size={16}/>));
  });
});
