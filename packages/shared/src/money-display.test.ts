import { describe, expect, it } from "vitest";
import { formatMinorAmount, formatMajorAmountInput, parseMajorAmountInput } from "./money-display";

const normalize = (value: string | null) => value?.replace(/\s/g, " ");
describe("minor-unit money presentation", () => {
  it.each([
    ["27000", "RUB", "270,00 RUB"],
    ["1", "RUB", "0,01 RUB"],
    ["-1", "USD", "-0,01 USD"],
    ["-101", "USD", "-1,01 USD"],
    ["0", "RUB", "0,00 RUB"],
    ["900719925474099312345", "RUB", "9 007 199 254 740 993 123,45 RUB"],
    ["42", "XTR", "42 XTR"],
  ])("formats %s %s exactly", (value, currency, expected) => {
    expect(normalize(formatMinorAmount(value, currency))).toBe(expected);
  });
  it("preserves the customer-facing currency symbol", () => {
    expect(normalize(formatMinorAmount(27000, "RUB", "symbol"))).toBe("270,00 ₽");
  });
  it("does not guess unsupported currencies, fractional minor units or unsafe numbers", () => {
    expect(formatMinorAmount("25", "EUR")).toBeNull();
    expect(formatMinorAmount("1.5", "RUB")).toBeNull();
    expect(formatMinorAmount(Number.MAX_SAFE_INTEGER + 1, "RUB")).toBeNull();
  });
});

describe("editable major-unit money presentation", () => {
  it.each([["200", "RUB", 20000], ["0,01", "USD", 1], ["199.90", "RUB", 19990], ["42", "XTR", 42], ["0", "RUB", 0]] as const)
    ("round-trips %s %s", (input, currency, minor) => {
      expect(parseMajorAmountInput(input, currency)).toBe(minor);
      expect(parseMajorAmountInput(formatMajorAmountInput(minor, currency)!, currency)).toBe(minor);
    });
  it("rejects unsupported currencies, unsafe integers and inexact input", () => {
    for (const input of ["", "-1", "1e2", "1.234", "1,2.3", "1 000", "NaN", "9007199254740992"]) expect(parseMajorAmountInput(input, "RUB")).toBeNull();
    expect(parseMajorAmountInput("1.0", "XTR")).toBeNull();
    expect(parseMajorAmountInput("1", "EUR")).toBeNull();
    expect(formatMajorAmountInput(Number.MAX_SAFE_INTEGER + 1, "USD")).toBeNull();
    expect(formatMajorAmountInput("1.2", "RUB")).toBeNull();
    expect(formatMajorAmountInput("1", "EUR")).toBeNull();
    expect(formatMajorAmountInput(101, "USD")).toBe("1,01");
  });
});
