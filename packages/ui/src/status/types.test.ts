import { expectTypeOf, it } from "vitest";
import { getStatus, type StatusCode } from "./core";
import { supportStatus } from "./registry/support";
import { orderStatus } from "./registry/orders";
it("retains literal domain code types", () => {
  expectTypeOf<StatusCode<typeof supportStatus>>().toEqualTypeOf<"OPEN" | "WAITING_CUSTOMER" | "IN_PROGRESS" | "RESOLVED" | "CLOSED">();
  expectTypeOf<StatusCode<typeof orderStatus>>().not.toEqualTypeOf<StatusCode<typeof supportStatus>>();
  expectTypeOf(getStatus(supportStatus, "OPEN").label).toEqualTypeOf<string>();
});
