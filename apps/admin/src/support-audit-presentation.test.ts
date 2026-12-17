import { describe,expect,it } from "vitest";
import { appendReplyTemplate,replyTemplates } from "./support-audit-presentation";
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
