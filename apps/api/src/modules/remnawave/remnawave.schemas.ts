import { z } from "zod";

// Схемы описывают только то, чем мы пользуемся. Лишние поля игнорируются, поэтому новые поля
// в ответах панели нас не ломают. Источник: официальный контракт @remnawave/backend-contract
// (тесты remnawave.contract.test.ts сверяют нас с ним).

export const USER_STATUSES = ["ACTIVE", "DISABLED", "LIMITED", "EXPIRED"] as const;
export type RemnawaveUserStatus = (typeof USER_STATUSES)[number];

const isoDate = z.iso.datetime().transform((value) => new Date(value));

export const remnawaveUserSchema = z.object({
  id: z.number().int().positive(), // в API 3.x пользователь адресуется по числовому id или username
  createdAt: isoDate.optional(),
  description: z.string().nullable().optional(),
  shortUuid: z.string(),
  vlessUuid: z.string().optional(),
  externalSquadUuid: z.string().nullish(),
  username: z.string(),
  email: z.email().nullish(),
  tag: z.string().nullish(),
  telegramId: z.number().int().nullish(),
  status: z.enum(USER_STATUSES),
  trafficLimitBytes: z.number(),
  expireAt: isoDate,
  hwidDeviceLimit: z.number().int().nullable(),
  // Готовая ссылка подписки: строить её самим не нужно
  subscriptionUrl: z.string(),
  activeInternalSquads: z.array(z.object({ uuid: z.string(), name: z.string() })),
});
export type RemnawaveUser = z.infer<typeof remnawaveUserSchema>;

// Все ответы панели приходят в обёртке { response: ... }
const envelope = <T extends z.ZodType>(schema: T) => z.object({ response: schema });

export const userResponseSchema = envelope(remnawaveUserSchema);
export const usersPageSchema = envelope(z.object({ users: z.array(remnawaveUserSchema).max(100),
  total: z.number().int().min(0).max(2_000_000_000),
}));
// Remnawave 3.4.11 /users/stream. Both contact keys must be present, even when null.
export const streamPageSize = 2;
export const usersStreamSchema = envelope(z.object({
  users: z.array(remnawaveUserSchema.extend({
    email: z.email().nullable(),
    telegramId: z.number().int().nullable(),
  })).max(streamPageSize),
  hasMore: z.boolean(),
  nextCursor: z.string().nullable(),
}));
export const internalSquadsResponseSchema = envelope(
  z.object({ internalSquads: z.array(z.object({ uuid: z.string(), name: z.string() })) }),
);
export const metadataResponseSchema = envelope(z.object({ version: z.string() }));

export const hwidDevicesResponseSchema = envelope(z.object({
  total: z.number().int().nonnegative(),
  devices: z.array(z.object({
    userId: z.number().int().positive(),
    hwid: z.string().min(1).max(512).optional(),
    platform: z.string().nullable(),
    deviceModel: z.string().nullable(),
    createdAt: isoDate,
    updatedAt: isoDate,
  })),
}));
