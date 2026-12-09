import { useQuery } from "@tanstack/react-query";
import type { PublicProductConfig } from "@vpn/shared/product";

/** Keep the shared validator out of synchronous startup. Never return unvalidated data. */
export async function readProductConfig(signal?: AbortSignal): Promise<PublicProductConfig | null> {
  const response = await fetch("/api/config", { signal, cache: "no-store", credentials: "omit" });
  if (response.status === 404) return null; // Previous Core during a rolling upgrade.
  if (!response.ok) throw new Error("Product configuration is unavailable");
  // Parse the response and load the unchanged shared schema in parallel.
  const [data, { publicProductConfig }] = await Promise.all([response.json(), import("@vpn/shared/product")]);
  signal?.throwIfAborted();
  return publicProductConfig.parse(data);
}
export function useProductConfig(enabled = true) {
  return useQuery({
    queryKey: ["product-config"],
    queryFn: ({ signal }) => readProductConfig(signal),
    retry: false, staleTime: 15_000, refetchInterval: 30_000, enabled,
  });
}
