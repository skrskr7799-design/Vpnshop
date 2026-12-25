import { z } from "zod";

// Exact values, not numeric coercion. Zero retains the existing behavior.
export const passwordAdmissionSlots = z.enum(["0","1","2"]).default("0").transform(value => Number(value));
