import { describe, expect, it } from "vitest";
import { geometryAttributes, type GeometryFamily, type GeometrySize } from "./core";
describe("MZT geometry contract", () => {
  it("defaults to a normal rounded card", () => {
    expect(geometryAttributes()).toEqual({"data-mzt-geometry":"rounded","data-mzt-geometry-size":"card"});
  });
  it("allows the approved families for full surfaces", () => {
    for (const family of ["rounded","cipher-duo","cipher-quad"] as GeometryFamily[])
      for (const size of ["card","dialog","panel"] as GeometrySize[])
        expect(geometryAttributes(family,size)["data-mzt-geometry"]).toBe(family);
  });
  it("keeps compact and explicitly small surfaces rounded", () => {
    for (const family of ["cipher-duo","cipher-quad"] as GeometryFamily[]) {
      for (const size of ["control","dense","chip"] as GeometrySize[])
        expect(geometryAttributes(family,size)["data-mzt-geometry"]).toBe("rounded");
      expect(geometryAttributes(family,"panel",true)["data-mzt-geometry"]).toBe("rounded");
    }
  });
});
