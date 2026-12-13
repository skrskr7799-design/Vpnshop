import { describe, expect, it } from "vitest";
import { financeCaseStatus, reasonDescription, filterCaption, isLiteralField, subscriptionRightCaption } from "./language-presentation";
describe("contextual language", () => {
  it("does not treat an open financial case as support", () => {
    expect(financeCaseStatus("OPEN")).toBe("Открыт");
    expect(financeCaseStatus("INVESTIGATING")).toBe("Проверка");
    expect(financeCaseStatus("RESOLVED")).toBe("Решён");
    expect(financeCaseStatus("toString")).toBeUndefined();
    expect(financeCaseStatus("FUTURE")).toBeUndefined();
  });
  it("retains explicit option labels and boolean meaning", () => {
    expect(filterCaption("OPEN", [{ value: "OPEN", label: "Открыта" }], "Ждём поддержки")).toBe("Открыта");
    expect(filterCaption("false", ["true", "false"])).toBe("Нет");
    expect(filterCaption("RECENT", ["RECENT"])).toBe("RECENT");
  });
  it("does not invent a reason for an unknown code", () => {
    expect(reasonDescription("PANEL_LOOKUP_INCOMPLETE")).toBe("Не удалось подтвердить отсутствие профиля на панели");
    expect(reasonDescription("PANEL_IDENTITY_UNVERIFIED")).toBe("Требуется повторная проверка контактов клиента");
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
    .toEqual(["Активна", "Приостановлена", "Запланирована", "Истекла", "Нет подписки", "Нужна сверка"]);
  expect(subscriptionRightCaption("FUTURE")).toBe("Неизвестно");
  expect(subscriptionRightCaption("toString")).toBe("Неизвестно");
});
