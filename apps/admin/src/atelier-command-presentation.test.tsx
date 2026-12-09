import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { commandGlyph, commandPresentation } from "./command-presentation";
import { Disclosure, SecureConfirmationDialog, QuietSignal } from "@vpn/ui";
import { ErrorSignal } from "@vpn/ui/error-signal";
import { PlusIcon, EditIcon, CheckIcon, StopIcon, ArchiveIcon, RefreshIcon, PauseIcon, PlayIcon, SendIcon, XIcon, EyeIcon, TerminalSquareIcon, InfoIcon, AlertTriangleIcon, RefundIcon, CardIcon, CalendarClockIcon, CalendarPlusIcon, CalendarMinusIcon, MonitorIcon, LogOutIcon, PasswordIcon, UserCogIcon, SearchIcon, ShieldLockIcon, ShieldCheckIcon, ShieldOffIcon, UnlockIcon, LockIcon, KeyIcon, TicketIcon, MailIcon, UserPlusIcon, UsersIcon } from "@vpn/ui/atelier";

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
    ["support.action", TicketIcon],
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
    ["user.panel_access.request",{kind:"UNLINK_ONE"},"unlink"],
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

describe("Atelier security command glyphs",()=>{
  it.each([
    ["staff.sessions.revoke",{},LogOutIcon],
    ["user.sessions.revoke",{},LogOutIcon],
    ["staff.session.revoke",{},LogOutIcon],
    ["user.password.set",{},PasswordIcon],
    ["staff.password.reset",{},PasswordIcon],
    ["staff.role",{},UserCogIcon],
    ["user.binding_review",{},SearchIcon],
    ["staff.totp.request",{},ShieldLockIcon],
    ["staff.self.totp.enroll",{},ShieldLockIcon],
    ["staff.totp.approve",{},ShieldCheckIcon],
    ["staff.totp.reset",{},RefreshIcon],
    ["staff.self.totp.disable",{},ShieldOffIcon],
    ["audience.apply",{kind:"REVOKE_SESSIONS"},LogOutIcon],
    ["user.account_status",{status:"ACTIVE"},UnlockIcon],
    ["user.account_status",{status:"BLOCKED"},LockIcon],
    ["staff.status",{status:"ACTIVE"},UnlockIcon],
    ["staff.status",{status:"BLOCKED"},LockIcon],
  ] as const)("renders contextual %s without changing reviewed presentation",(operation,payload,Glyph)=>{
    const before=commandPresentation(operation,payload);
    expect(commandGlyph(operation,payload)).toBe(Glyph);
    expect(renderToStaticMarkup(<Disclosure label="Операция" variant="action" {...before} icon={commandGlyph(operation,payload)}>Данные</Disclosure>)).toContain(renderToStaticMarkup(<Glyph size={18}/>));
    expect(commandPresentation(operation,payload)).toEqual(before);
  });
});

it("uses a key for access rotation, retains original unlink and danger policy",()=>{
  expect(commandGlyph("user.panel_access.request",{kind:"ROTATE"})).toBe(KeyIcon);
  expect(commandPresentation("user.panel_access.request",{kind:"ROTATE"})).toEqual({icon:"key",danger:true});
  for(const kind of ["UNLINK_ONE","UNLINK_ALL"]){
    expect(commandGlyph("user.panel_access.request",{kind})).toBe("unlink");
    expect(commandPresentation("user.panel_access.request",{kind})).toEqual({icon:"unlink",danger:true});
  }
});

it("separates a ticket action from replying and keeps the legacy command policy",()=>{
  expect(commandGlyph("support.action",{priority:"URGENT"})).toBe(TicketIcon);
  expect(commandGlyph("support.reply",{})).toBe(SendIcon);
  expect(commandPresentation("support.action",{priority:"URGENT"}).icon).toBe("support");
});

describe("RF-04B residual administrative command coverage",()=>{
  it.each([
    ["user.subscription_link_policy",KeyIcon,"key"],
    ["settings.subscription_link_policy",KeyIcon,"key"],
    ["staff.invite",MailIcon,"mail"],
    ["user.password.send_reset",MailIcon,"mail"],
    ["staff.create",UserPlusIcon,"userPlus"],
    ["user.create",UserPlusIcon,"userPlus"],
    ["settings.registration",UserPlusIcon,"users"],
    ["inventory.adopt_candidate",UsersIcon,"users"],
  ] as const)("renders %s without modifying the previous policy",(operation,Glyph,legacy)=>{
    expect(commandPresentation(operation)).toEqual({icon:legacy,danger:false});
    expect(commandGlyph(operation)).toBe(Glyph);
    const html=renderToStaticMarkup(<Disclosure label="Операция" variant="action" {...commandPresentation(operation)} icon={commandGlyph(operation)}>Форма</Disclosure>);
    expect(html).toContain(renderToStaticMarkup(<Glyph size={18}/>));
    const confirmation=renderToStaticMarkup(<SecureConfirmationDialog open title="Проверка" onClose={()=>{}} headerIcon={commandGlyph(operation)}>Данные</SecureConfirmationDialog>);
    expect(confirmation).toContain(renderToStaticMarkup(<Glyph size={22}/>));
  });
});
