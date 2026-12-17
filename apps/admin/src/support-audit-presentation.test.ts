import { describe,expect,it } from "vitest";
import { appendReplyTemplate,recordedAuditChange,replyTemplates } from "./support-audit-presentation";
describe("CX-05 quick replies",()=>{
  it("appends to editable drafts without overwriting typed content",()=>{
    expect(appendReplyTemplate("","Ответ")).toBe("Ответ");
    expect(appendReplyTemplate("Начало","Ответ")).toBe("Начало Ответ");
    expect(appendReplyTemplate("Начало\n","Ответ")).toBe("Начало\nОтвет");
    expect(replyTemplates).toHaveLength(4);
  });
  it("does not truncate an over-limit draft or accept an empty template",()=>{
    expect(appendReplyTemplate("a".repeat(1998),"b")).toHaveLength(2000);
    expect(appendReplyTemplate("a".repeat(1999),"b")).toBeNull();
    expect(appendReplyTemplate("abc"," ")).toBeNull();
  });
});

describe("CX-05 recorded audit change",()=>{
  const role={action:"staff.role",outcome:"SUCCEEDED",entityId:"staff-1",delta:{userId:"staff-1",before:"SUPPORT",after:"ADMIN",version:3}};
  it("compares only explicitly recorded corresponding role and status values",()=>{
    expect(recordedAuditChange(role)).toEqual({label:"Роль сотрудника",prior:"Поддержка",next:"Администратор",state:"changed"});
    expect(recordedAuditChange({action:"staff.status",outcome:"SUCCEEDED",entityId:"staff-1",delta:{id:"staff-1",before:"ACTIVE",status:"BLOCKED"}})).toMatchObject({prior:"Активен",next:"Заблокирован",state:"changed"});
    expect(recordedAuditChange({...role,delta:{...role.delta,after:"SUPPORT"}})?.state).toBe("unchanged");
  });
  it("rejects missing, failed, unrelated or unreviewed historical facts",()=>{
    for(const entry of [{...role,outcome:"FAILED"},{...role,delta:null},{...role,delta:{after:"ADMIN"}},{...role,entityId:"other"},{...role,delta:{...role.delta,after:"DISABLED"}},{...role,action:"plan.publish"}])expect(recordedAuditChange(entry)).toBeNull();
  });
});
