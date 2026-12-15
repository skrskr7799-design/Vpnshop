import { describe, expect, it } from "vitest";
import { commandPresentation, staffLifecycleReview } from "./command-presentation";
describe("administrative command presentation", () => {
  it.each([
    ["inventory.cancel", {}, "stop", true],
    ["inventory.start", {}, "play", false],
    ["user.account_status", { status: "ACTIVE" }, "unlock", false],
    ["staff.status", { status: "BLOCKED" }, "lock", true],
    ["subscription.change", { kind: "EXTEND" }, "plus", false],
    ["subscription.change", { kind: "SHORTEN" }, "minus", true],
    ["user.panel_access.request", { kind: "UNLINK_ONE" }, "unlink", true],
    ["audience.apply", { kind: "REVOKE_SESSIONS" }, "out", true],
    ["audience.preview", { kind: "REVOKE_SESSIONS" }, "eye", false],
    ["future.command", {}, "terminal", false],
  ] as const)("renders %s and its payload without changing policy", (operation, payload, icon, danger) => {
    expect(commandPresentation(operation, payload)).toEqual({ icon, danger });
  });
});

it("distinguishes a request for second approval from an immediate disruptive reset", () => {
  expect(commandPresentation("staff.totp.request")).toEqual({icon:"shield",danger:false,impact:"attention"});
  expect(commandPresentation("staff.totp.reset")).toEqual({icon:"shield",danger:true});
});

it("describes the three distinct staff lifecycle outcomes without changing command impact", () => {
  expect(staffLifecycleReview("staff.archive")?.next).toBe("ARCHIVED");
  expect(staffLifecycleReview("staff.unarchive")?.next).toBe("DEACTIVATED");
  expect(staffLifecycleReview("staff.restore")?.next).toBe("ACTIVE");
  expect(staffLifecycleReview("staff.unarchive")?.description).toContain("Доступ останется закрытым");
  expect(staffLifecycleReview("staff.restore")?.description).toContain("24 часа");
  expect(staffLifecycleReview("staff.status")).toBeUndefined();
  expect(commandPresentation("staff.archive").danger).toBe(true);
  expect(commandPresentation("staff.restore").danger).toBe(true);
  expect(commandPresentation("staff.unarchive").danger).toBe(false);
});
