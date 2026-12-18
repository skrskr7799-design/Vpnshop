import { stagingPanel } from "./config/staging-panel";
import { inspectPanel } from "./modules/remnawave/remnawave.compat";

// One-shot read-only probe for doctor inside each API container.
const target = stagingPanel(5000);
if (!target) throw new Error("Panel disabled");
const report = await inspectPanel(target.client, target.squads, null);
console.log(report.reason ?? "OK");
