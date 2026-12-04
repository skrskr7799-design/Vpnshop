import { describe, expect, it } from "vitest";
import { financeCaseStatus, reasonDescription, filterCaption, isLiteralField, subscriptionRightCaption } from "./language-presentation";
describe("contextual language", () => {
  it("does not treat an open financial case as support", () => {
    expect(financeCaseStatus("OPEN")).toBe("Открыта");
    expect(financeCaseStatus("INVESTIGATING")).toBe("На проверке");
    expect(financeCaseStatus("RESOLVED")).toBe("Завершена");
    expect(financeCaseStatus("toString")).toBeUndefined();
    expect(financeCaseStatus("FUTURE")).toBeUndefined();
  });
  it("retains explicit option labels and boolean meaning", () => {
    expect(filterCaption("OPEN", [{ value: "OPEN", label: "Открыта" }], "Ждём поддержки")).toBe("Открыта");
    expect(filterCaption("false", ["true", "false"])).toBe("Нет");
    expect(filterCaption("RECENT", ["RECENT"])).toBe("RECENT");
  });
  it("does not invent a reason for an unknown code", () => {
    expect(reasonDescription("PANEL_DISABLED")).toBe("Выдача через Remnawave отключена");
    expect(reasonDescription("FUTURE_CODE")).toBe("Причина в подробностях");
  });
});

it("keeps user text out of enum translation", () => {
  for (const key of ["name","title","body","subject","publicReply","reason","mztName","username","code"]) expect(isLiteralField(key)).toBe(true);
  for (const key of ["status","kind","provider","reasonCode"]) expect(isLiteralField(key)).toBe(false);
});

it("localizes every subscription right without leaking enum codes or guessing unknown states", () => {
  expect(["ACTIVE", "HELD", "SCHEDULED", "EXPIRED", "EMPTY", "LEGACY_REVIEW"].map(subscriptionRightCaption))
    .toEqual(["Действует", "Приостановлена", "Запланирована", "Срок истёк", "Отсутствует", "Требует проверки"]);
  expect(subscriptionRightCaption("FUTURE")).toBe("Состояние неизвестно");
  expect(subscriptionRightCaption("toString")).toBe("Состояние неизвестно");
});
