import { describe, expect, it } from "vitest";
import { deviceCountText, supportCaption } from "./language";
describe("device limit wording", () => {
  it.each([[1,"1 устройства"],[2,"2 устройств"],[5,"5 устройств"],[11,"11 устройств"],[21,"21 устройства"],[100,"100 устройств"]])("renders genitive after до: %s", (count, expected) => expect(deviceCountText(count)).toBe(expected));
});

it("renders standalone counts", () => {
  expect(deviceCountText(1,false)).toBe("1 устройство");
  expect(deviceCountText(3,false)).toBe("3 устройства");
  expect(deviceCountText(12,false)).toBe("12 устройств");
});

it("uses the support context and safe unknown fallback", () => {
  expect(supportCaption("OPEN")).toBe("Ожидает ответа поддержки");
  expect(supportCaption("WAITING_CUSTOMER")).toBe("Ждём вашего ответа");
  expect(supportCaption("FUTURE")).toBe("Состояние уточняется");
  expect(supportCaption("toString")).toBe("Состояние уточняется");
});
