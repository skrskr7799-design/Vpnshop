import { describe, expect, it } from "vitest";
import { ticketCustomerIdentity } from "./ticket-presentation";
describe("support record identity", () => {
  it("shows MZT name and exactly the authorized contact", () => {
    expect(ticketCustomerIdentity({ customer: "Roman", customerIdentities: ["Email · r•••@example.invalid", "Google подключён"] })).toEqual({ name: "Roman", email: "r•••@example.invalid" });
    expect(ticketCustomerIdentity({ customer: "Roman", customerIdentities: ["Email · roman@example.invalid"] })).toEqual({ name: "Roman", email: "roman@example.invalid" });
  });
  it("avoids repeating email fallback or manufacturing email for other identities", () => {
    expect(ticketCustomerIdentity({ customer: "Email · r•••@example.invalid", customerIdentities: ["Email · r•••@example.invalid"] })).toEqual({ name: "r•••@example.invalid" });
    expect(ticketCustomerIdentity({ customer: "r•••@example.invalid", customerIdentities: ["Email · r•••@example.invalid"] })).toEqual({ name: "r•••@example.invalid" });
    expect(ticketCustomerIdentity({ customer: "Roman", customerIdentities: ["Telegram · •••1234"] })).toEqual({ name: "Roman" });
    expect(ticketCustomerIdentity({ customer: "Клиент № abc", customerIdentities: [] })).toEqual({ name: "Клиент № abc" });
    expect(ticketCustomerIdentity({ customer: null, customerIdentities: [null, "", "Google подключён"] })).toEqual({ name: "Google подключён" });
    expect(ticketCustomerIdentity({})).toEqual({ name: null });
  });
});
