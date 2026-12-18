import { synchronizeAdminPolicy } from "./modules/admin/auth/policy";
import { panelReport } from "./modules/remnawave/panel-health";
import { stagingPanel } from "./config/staging-panel";
import { buildAdminApp } from "./modules/admin/admin-app";
import { env } from "./config/env";
import { listen } from "./lib/listener";

if (!env.ADMIN_ENABLED || env.MZT_PROCESS !== "admin") throw new Error("Admin process is disabled");
const app = await buildAdminApp({
  assignmentPanel: stagingPanel(5000)?.panel,
  panel: {
    async getMetadata() {
      const response = await fetch("http://worker:3002/panel", { redirect: "error", signal: AbortSignal.timeout(3000) });
      return panelReport.parse(await response.json());
    },
  },
});
await synchronizeAdminPolicy();
await listen(app, { host: env.ADMIN_HOST, port: env.ADMIN_PORT });
