import type { Subscription } from "@prisma/client";

export type DevicePolicy = Pick<Subscription, "adminDeviceLimitInherited" | "adminDeviceLimit" | "adoptedProfile" | "adoptedDeviceLimit">;

// Null on an adopted profile means dynamic panel inheritance, never a missing snapshot.
export function effectiveLimit(subscription: DevicePolicy, period: number | null) {
  if (subscription.adminDeviceLimitInherited) return null;
  return subscription.adminDeviceLimit ?? (subscription.adoptedProfile ? subscription.adoptedDeviceLimit : period);
}
