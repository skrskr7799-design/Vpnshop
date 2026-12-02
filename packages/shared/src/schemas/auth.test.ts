import { describe, expect, it } from "vitest";
import { loginSchema, registerSchema, resetPasswordSchema } from "./auth";

describe("auth schemas", () => {
  it("нормализует email: trim + lowercase", () => {
    const r = registerSchema.parse({ email: "  User@Example.COM ", name: "Roman", password: "correct-horse-battery" });
    expect(r.email).toBe("user@example.com");
  });

  it("отклоняет короткий пароль при регистрации", () => {
    expect(registerSchema.safeParse({ email: "a@b.co", name: "Roman", password: "short" }).success).toBe(false);
  });

  it("отклоняет невалидный email", () => {
    expect(loginSchema.safeParse({ email: "not-an-email", password: "x" }).success).toBe(false);
  });

  it("при сбросе пароля тоже требует минимальную длину", () => {
    expect(resetPasswordSchema.safeParse({ token: "t".repeat(30), password: "short" }).success).toBe(false);
  });
});

it("validates the permanent MZT name without rewriting its case", async () => {
  const { mztNameSchema } = await import("./mzt-name");
  expect(mztNameSchema.parse("Roman_01")).toBe("Roman_01");
  expect(mztNameSchema.parse("79998887766")).toBe("79998887766");
  for (const name of ["Admin", "MZT_Roman", "r@x.io", "Имя", "ab", "a".repeat(25)]) {
    expect(mztNameSchema.safeParse(name).success).toBe(false);
  }
});
