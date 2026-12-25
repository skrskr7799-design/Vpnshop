import { z } from "zod";
export const readAdmissionMode = z.enum(["legacy", "verified-read-v1"]).default("legacy");
