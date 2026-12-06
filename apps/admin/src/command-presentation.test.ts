import { describe, expect, it } from "vitest";
import { commandPresentation } from "./command-presentation";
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
