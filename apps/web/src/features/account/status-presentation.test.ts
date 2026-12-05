import { describe, expect, it } from "vitest";
import { connectionPresentation, subscriptionHeroStatus, subscriptionConnectionStatus } from "./status-presentation";

describe("customer status presentation", () => {
  it("never replaces held, expired or legacy rights with successful delivery", () => {
    expect(subscriptionHeroStatus("HELD", "READY", false).label).toBe("Приостановлена");
    expect(subscriptionHeroStatus("EXPIRED", "READY", false).label).toBe("Истекла");
    expect(subscriptionHeroStatus("LEGACY_REVIEW", "READY", false).tone).toBe("attention");
    expect(subscriptionConnectionStatus("HELD", "READY").tone).not.toBe("success");
    expect(subscriptionConnectionStatus("ACTIVE", "READY", false).tone).not.toBe("success");
  });
  it("distinguishes subscription, delivery and payment", () => {
    expect(subscriptionHeroStatus("ACTIVE", "WAITING", false).tone).toBe("waiting");
    expect(subscriptionHeroStatus("ACTIVE", "READY", true).label).toBe("Скоро истечёт");
    expect(subscriptionHeroStatus("ACTIVE", "READY", false).label).toBe("Активна");
    expect(subscriptionHeroStatus(undefined, null, false, "UNKNOWN").label).toBe("Уточняется");
  });
  it("does not imply link readiness for blocked, stale or rotating links", () => {
    expect(connectionPresentation("ACTIVE", "READY", true, true, false).label).toBe("Обновление");
    expect(connectionPresentation("ACTIVE", "READY", false, false, false).label).toBe("Ссылка отключена");
    expect(connectionPresentation("ACTIVE", "READY", false, true, false).tone).not.toBe("success");
    expect(connectionPresentation("ACTIVE", "WAITING", false, true, false).tone).not.toBe("success");
    expect(connectionPresentation("ACTIVE", "READY", false, true, true).label).toBe("Готово");
  });
});
