import { describe, expect, it } from "vitest";
import { contextualStatus, contextualCaption, nestedStatusSource, serviceConfiguration, observationPresentation, permissionPresentation, commandStatusSource, audienceStatusSource } from "./status-presentation";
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
    expect(contextualStatus("/subscriptions", "delivery", "READY")?.label).toBe("Готово");
    expect(contextualStatus("/subscriptions", "right", "READY")?.known).toBe(false);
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

it("separates freshness, configuration and permission", () => {
  expect(observationPresentation("UNAVAILABLE", "PANEL_DISABLED").tone).toBe("neutral");
  expect(observationPresentation("UNAVAILABLE", "PANEL_UNAVAILABLE").tone).toBe("danger");
  expect(serviceConfiguration("CONFIGURED_UNVERIFIED", "integration").tone).toBe("attention");
  expect(serviceConfiguration(true, "integration").known).toBe(false);
  expect(serviceConfiguration(true, "maintenance").tone).toBe("attention");
  expect(serviceConfiguration(false, "feature").label).toBe("Отключено");
  expect(permissionPresentation(undefined).known).toBe(false);
});
it("keeps command and audience results contextual", () => {
  expect(contextualStatus(commandStatusSource("refund.approve"), "status", "APPROVED_WAITING_PROVIDER")?.tone).toBe("waiting");
  expect(commandStatusSource("unknown.command")).toBeUndefined();
  expect(contextualStatus(audienceStatusSource("COMPENSATE"), "status", "CHANGED")?.tone).toBe("attention");
  expect(contextualStatus(audienceStatusSource("REVOKE_SESSIONS"), "status", "REVOKED")?.label).toBe("Сеансы завершены");
  expect(contextualStatus(audienceStatusSource("MARKETING"), "status", "NO_CONSENT")?.tone).toBe("neutral");
});

it("covers real staff enrollment, adoption and email fields without conflating them", () => {
  expect(contextualStatus("/staff", "enrollmentState", "ENROLLED")?.tone).toBe("success");
  expect(contextualStatus("/staff", "enrollmentState", "PENDING")?.label).toBe("Не подключён");
  expect(contextualStatus("/staff", "enrollmentState", "REVIEW")?.tone).toBe("attention");
  expect(contextualStatus("/staff", "enrollmentState", "CONFIRMED")?.known).toBe(false);
  expect(contextualStatus("/operations/inventory/example/findings", "adoptionState", "ADOPTED")?.label).toBe("Принят");
  expect(contextualStatus("/operations/inventory/example/findings", "adoptionState", "REVIEW")?.tone).toBe("attention");
  expect(contextualStatus("/users", "emailVerified", false)?.label).toBe("Не подтверждена");
  expect(contextualStatus("/users", "emailVerified", true)?.tone).toBe("success");
  expect(contextualStatus("/jobs", "observations", "ACTIVE")).toBeUndefined();
  expect(commandStatusSource("order.reconcile")).toBeUndefined();
  expect(commandStatusSource("user.panel_access.reset_budget")).toBeUndefined();
  expect(commandStatusSource("inventory.adopt_candidate")).toBe("panel-adoption");
  expect(commandStatusSource("staff.status")).toBe("/staff");
  expect(audienceStatusSource("UNKNOWN")).toBeUndefined();
  expect(contextualStatus(audienceStatusSource("COMPENSATE"), "status", "REVOKED")?.known).toBe(false);
});

it("recognizes archive, invitation and reset states only in their staff contexts", () => {
  expect(contextualCaption("/staff","status","ARCHIVED")).toBe("В архиве");
  for (const code of ["ACTIVE","EXPIRED","CONSUMED","REPLACED","ISSUER_INVALIDATED","REVOKED"])
    expect(contextualStatus("/staff/invitations","status",code)?.known).toBe(true);
  for (const code of ["PENDING","APPROVED","EXPIRED","STALE","CANCELED"])
    expect(contextualStatus("/staff/fixture/resets","status",code)?.known).toBe(true);
  expect(contextualStatus("/users","status","ARCHIVED")?.known).toBe(false);
});
