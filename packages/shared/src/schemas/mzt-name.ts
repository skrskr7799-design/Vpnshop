import { z } from "zod";

export const MZT_RESERVED_NAMES = ["admin", "administrator", "owner", "root", "support", "system", "moderator", "staff", "mzt"] as const;
const reserved = new Set<string>(MZT_RESERVED_NAMES);

export const mztNameSchema = z.string().regex(/^[A-Za-z0-9_]{3,24}$/, "Используйте 3–24 латинские буквы, цифры или подчёркивания")
  .refine(name => !reserved.has(name.toLowerCase()) && !name.toLowerCase().startsWith("mzt_"), "Это имя зарезервировано");
export const mztPanelUsername = (name: string) => "MZT_" + name;
