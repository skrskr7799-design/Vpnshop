import { describe, expect, it } from "vitest";
import { notificationCategory, notificationPageEvents } from "./notification-presentation";
const rows=[{id:"a",kind:"CREATED"},{id:"b",kind:"PAYMENT_CASE"},{id:"c",kind:"WORKER_STALE"},{id:"d",kind:"UNKNOWN"},{id:"b",kind:"PAYMENT_CASE"}];
describe("CX-03B notification feed projection", () => {
  it("preserves received order, deduplicates exact identity, and never invents events", () => {
    expect(notificationPageEvents(rows,"all").map(row=>row.id)).toEqual(["a","b","c","d"]);
    expect(notificationPageEvents(rows,"finance")).toEqual([rows[1]]);
    expect(notificationPageEvents(rows,"registration")).toEqual([]);
    expect(rows).toHaveLength(5);
  });
  it("classifies only reviewed kinds and keeps unknown events available", () => {
    expect(notificationCategory("CUSTOMER_REPLY")).toBe("support");
    expect(notificationCategory("REGISTRATION_REVIEW")).toBe("registration");
    expect(notificationCategory("FULFILLMENT_REVIEW")).toBe("operations");
    expect(notificationCategory("FUTURE_KIND")).toBe("other");
    expect(notificationPageEvents(rows,"other")).toEqual([rows[3]]);
  });
});
