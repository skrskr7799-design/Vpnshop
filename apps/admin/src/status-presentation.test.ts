import { describe, expect, it } from "vitest";
import { contextualStatus, contextualCaption, nestedStatusSource } from "./status-presentation";
describe("admin status source", () => {
  it("resolves the same code in separate domains", () => {
    expect(contextualCaption("/support/cases", "status", "OPEN")).toBe("Ждёт поддержки");
    expect(contextualCaption("/payments/cases", "status", "OPEN")).toBe("Открыт");
    expect(contextualCaption("/users", "status", "ACTIVE")).toBe("Активен");
    expect(contextualCaption("/users", "right", "ACTIVE")).toBe("Активна");
  });
  it("does not confuse fulfillment job delivery with owner delivery", () => {
    expect(contextualStatus("/orders", "delivery", "VERIFY_PENDING")?.label).toBe("Сверка");
    expect(contextualStatus("/orders", "delivery", "READY")?.known).toBe(false);
    expect(contextualStatus("user-coverage", "delivery", "READY")?.label).toBe("Готово");
    expect(nestedStatusSource("/orders", "attempts")).toBe("order-attempts");
    expect(contextualStatus("order-attempts", "status", "UNKNOWN")?.tone).toBe("attention");
  });
  it("does not guess the context of arbitrary fields or unknown values", () => {
    expect(contextualStatus("/users", "name", "ACTIVE")).toBeUndefined();
    expect(contextualStatus("/unknown", "status", "OPEN")).toBeUndefined();
    expect(contextualStatus("/orders", "status", "FUTURE")?.known).toBe(false);
    expect(contextualStatus("/orders", "status", "toString")?.tone).toBe("neutral");
    expect(contextualStatus("/orders/example/finance", "status", "SUCCEEDED")?.label).toBe("Подтверждён");
    expect(contextualStatus("/plans", "isActive", false)?.label).toBe("Не в продаже");
  });
});
