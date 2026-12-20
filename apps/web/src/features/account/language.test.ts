import { describe, expect, it } from "vitest";
import { deviceCountText, supportCaption, registrationLabel, discoveryRefreshInterval, discoveryMessage } from "./language";
describe("device limit wording", () => {
  it.each([[1,"1 устройства"],[2,"2 устройств"],[5,"5 устройств"],[11,"11 устройств"],[21,"21 устройства"],[100,"100 устройств"]])("renders genitive after до: %s", (count, expected) => expect(deviceCountText(count).replace(/\s/g, " ")).toBe(expected));
});

it("renders standalone counts", () => {
  expect(deviceCountText(1,false).replace(/\s/g, " ")).toBe("1 устройство");
  expect(deviceCountText(3,false).replace(/\s/g, " ")).toBe("3 устройства");
  expect(deviceCountText(12,false).replace(/\s/g, " ")).toBe("12 устройств");
});

it("uses the support context and safe unknown fallback", () => {
  expect(supportCaption("OPEN")).toBe("Ожидание");
  expect(supportCaption("WAITING_CUSTOMER")).toBe("Нужен ответ");
  expect(supportCaption("FUTURE")).toBe("Неизвестно");
  expect(supportCaption("toString")).toBe("Неизвестно");
});

it("preserves nonbreaking count/unit and rejects invalid device counts", () => {
  expect(deviceCountText(21)).toBe("21\u00a0устройства");
  expect(deviceCountText(-1)).toBe("—");
  expect(deviceCountText(NaN, false)).toBe("—");
});

it("distinguishes inherited and unlimited registration limits", () => {
  expect(deviceCountText(null)).toBe("Лимит не указан");
  expect(deviceCountText(0)).toBe("Без ограничения");
});

it("renders inherited limits without exposing the panel", () => {
  expect(registrationLabel(4,null)).toBe("Зарегистрировано устройств: 4");
  expect(registrationLabel(4,0)).toBe("Зарегистрировано устройств: 4 · Без ограничений");
  expect(registrationLabel(4,5)).toBe("Зарегистрировано устройств: 4 из 5");
  expect(registrationLabel(undefined,null)).toBe("Лимит устройств не указан");
});
it("polls only while discovery or adoption actively progresses", () => {
  const summary = { serverTime: new Date().toISOString(), subscription: null };
  expect(discoveryRefreshInterval(summary)).toBe(false);
  expect(discoveryRefreshInterval({ ...summary, discoveryState: "SEARCHING" })).toBe(4000);
  expect(discoveryRefreshInterval({ ...summary, discoveryState: "ADOPTING" })).toBe(4000);
  expect(discoveryRefreshInterval({ ...summary, discoveryState: "WAITING_REVIEW" })).toBe(false);
  expect(discoveryRefreshInterval({ ...summary, discoveryState: "REVIEW" })).toBe(false);
  expect(discoveryMessage(undefined)).toBeNull();
});
