import type { LoginInput } from "@vpn/shared/auth";
import type { Resolver } from "react-hook-form";

/** Keep the first sign-in view eager; load the existing resolver on validation.
 * A failed module load must never permit submission with unvalidated values. */
export function createDeferredLoginResolver(
  load: () => Promise<{ loginResolver: Resolver<LoginInput> }> = () => import("./login-form-resolver"),
): Resolver<LoginInput> {
  return async (values, context, options) => {
    let resolver: Resolver<LoginInput>;
    try {
      ({ loginResolver: resolver } = await load());
    } catch {
      const field = options.names?.includes("password") ? "password" : "email";
      return { values: {}, errors: { [field]: { type: "validate", message: "Не удалось загрузить проверку. Обновите страницу." } } };
    }
    return resolver(values, context, options);
  };
}

export const deferredLoginResolver = createDeferredLoginResolver();
