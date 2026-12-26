import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/laboratory.ts", "src/panel-check.ts", "src/server.ts", "src/admin.ts", "src/admin-local.ts", "src/worker.ts", "src/billing.ts", "src/notifications.ts", "src/exporter.ts"],
  format: ["esm"],
  target: "node22",
  clean: true,
  sourcemap: true,
  // shared отдаётся исходниками, поэтому вшиваем его в бандл
  noExternal: ["@vpn/shared"],
});
