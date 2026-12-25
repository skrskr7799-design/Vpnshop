import type { ReadAdmissionSnapshot } from "./read-admission";
import type { ResourceLane } from "./resource-lane";

type LaneSnapshot = ReturnType<ResourceLane["snapshot"]>;
const stages = ["aggregate","source","actor"] as const;
const outcomes = ["admitted","quota","capacity"] as const;
const refusals = ["full","expired","cancelled","closed"] as const;

// Fixed schema: 35 series per API process including the two HTTP status
// series rendered separately in telemetry.ts. No labels from request data.
// Disabled policies emit zero plus an explicit enabled=0; absent scrape
// remains different from a disabled policy. No I/O, timers or store walks.
export function renderAdmissionMetrics(read: ReadAdmissionSnapshot | null, password: LaneSnapshot | null): string {
  const lanes = [["read_handler",read?.handlers ?? null],["password",password]] as const;
  return [
    "# TYPE mzt_admission_policy_enabled gauge",
    `mzt_admission_policy_enabled{policy="verified_read"} ${read ? 1 : 0}`,
    `mzt_admission_policy_enabled{policy="password"} ${password ? 1 : 0}`,
    "# TYPE mzt_admission_read_decisions_total counter",
    ...stages.flatMap(stage => outcomes.map(outcome =>
      `mzt_admission_read_decisions_total{stage="${stage}",outcome="${outcome}"} ${read?.decisions[stage][outcome] ?? 0}`)),
    "# TYPE mzt_admission_read_bucket_keys gauge",
    `mzt_admission_read_bucket_keys{scope="source"} ${read?.sourceKeys ?? 0}`,
    `mzt_admission_read_bucket_keys{scope="actor"} ${read?.actorKeys ?? 0}`,
    "# TYPE mzt_admission_read_bucket_limit gauge",
    `mzt_admission_read_bucket_limit{scope="source"} ${read?.sourceLimit ?? 0}`,
    `mzt_admission_read_bucket_limit{scope="actor"} ${read?.actorLimit ?? 0}`,
    "# TYPE mzt_admission_lane_active gauge",
    ...lanes.map(([lane,s]) => `mzt_admission_lane_active{lane="${lane}"} ${s?.active ?? 0}`),
    "# TYPE mzt_admission_lane_waiting gauge",
    ...lanes.map(([lane,s]) => `mzt_admission_lane_waiting{lane="${lane}"} ${s?.waiting ?? 0}`),
    "# TYPE mzt_admission_lane_limit gauge",
    ...lanes.map(([lane,s]) => `mzt_admission_lane_limit{lane="${lane}"} ${s?.activeLimit ?? 0}`),
    "# TYPE mzt_admission_lane_started_total counter",
    ...lanes.map(([lane,s]) => `mzt_admission_lane_started_total{lane="${lane}"} ${s?.started ?? 0}`),
    "# TYPE mzt_admission_lane_completed_total counter",
    ...lanes.map(([lane,s]) => `mzt_admission_lane_completed_total{lane="${lane}"} ${s?.completed ?? 0}`),
    "# TYPE mzt_admission_lane_refusals_total counter",
    ...lanes.flatMap(([lane,s]) => refusals.map(reason =>
      `mzt_admission_lane_refusals_total{lane="${lane}",reason="${reason}"} ${s?.refusals[reason] ?? 0}`)),
  ].join("\n");
}
