import type { Logger } from "../../lib/log";
import type { RemnawaveClient } from "./remnawave.client";

// Проверенные исходники для контракта 3.4.17 перечислены в docs/remnawave-integration.md.
export const supportedPanel = (version: string) => version === "3.4.9" || version === "3.4.11";

// Проверка при старте. Ничего не роняет: панель может быть временно недоступна,
// а API магазина должен подняться. Только предупреждает в логах.
export async function checkPanelCompatibility(
  client: Pick<RemnawaveClient, "getMetadata" | "listInternalSquads">,
  log: Logger,
  internalSquadUuids: string[],
): Promise<void> {
  try {
    const { version } = await client.getMetadata();
    if (supportedPanel(version)) {
      log.info({ version }, "Remnawave: версия панели совместима");
    } else {
      log.warn(
        { version, supported: "3.4.9, 3.4.11" },
        "Remnawave: версия панели отличается от той, под которую написан клиент. Сверьте схемы с контрактом",
      );
    }

    const known = new Set((await client.listInternalSquads()).map((s) => s.uuid));
    const missing = internalSquadUuids.filter((uuid) => !known.has(uuid));
    if (missing.length > 0) {
      log.error({ missing }, "Remnawave: настроенные internal squads не найдены в панели");
    }
  } catch (err) {
    log.warn({ err }, "Remnawave: не удалось проверить панель при старте");
  }
}
