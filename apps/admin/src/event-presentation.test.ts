import { describe, expect, it } from "vitest";
import { auditEventPresentation } from "./event-presentation";
describe("audit event presentation", () => {
  it("assigns distinct symbols and factual action labels", () => {
    expect(auditEventPresentation("support.reply")).toEqual({label:"Ответ на обращение",symbol:"message"});
    expect(auditEventPresentation("admin.login").symbol).toBe("shield");
    expect(auditEventPresentation("refund.approve")).toEqual({label:"Одобрение возврата",symbol:"refund"});
    expect(auditEventPresentation("user.panel_access.request").label).toBe("Запрос операции подключения");
  });
  it("never guesses unknown action codes or prototype keys", () => {
    for (const value of ["future.operation","constructor","__proto__",null]) expect(auditEventPresentation(value)).toEqual({label:"Другое действие",symbol:"unknown"});
  });
});
