import { describe, expect, it } from "vitest";
import { selectedContextRows } from "./context-pocket";

describe("CX-02 context selection", () => {
  const rows = [{id:"one",reference:"1"},{id:"two",reference:"2"}];
  it("uses only current rows and preserves displayed order", () => {
    expect(selectedContextRows(rows,new Set(["two","missing","one"]))).toEqual(rows);
  });
  it("does not expose stale or unselected rows", () => {
    expect(selectedContextRows(rows,new Set(["missing"]))).toEqual([]);
    expect(selectedContextRows(rows,new Set())).toEqual([]);
    expect(selectedContextRows(rows,new Set(["two"]))).toEqual([rows[1]]);
  });
});
