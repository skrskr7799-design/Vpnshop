export type GeometryFamily = "rounded" | "cipher-duo" | "cipher-quad";
export type GeometrySize = "control" | "card" | "dialog" | "panel" | "dense" | "chip";

/** Small or compact surfaces must never request a chamfer. Decorative only. */
export function geometryAttributes(family: GeometryFamily = "rounded", size: GeometrySize = "card", small = false) {
  return {
    "data-mzt-geometry": small || size === "control" || size === "dense" || size === "chip" ? "rounded" : family,
    "data-mzt-geometry-size": size,
  } as const;
}
