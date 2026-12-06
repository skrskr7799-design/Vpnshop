import { zodResolver } from "@hookform/resolvers/zod";
import { loginSchema, type LoginInput } from "@vpn/shared/auth";
import type { Resolver } from "react-hook-form";

export const loginResolver: Resolver<LoginInput> = zodResolver(loginSchema);
