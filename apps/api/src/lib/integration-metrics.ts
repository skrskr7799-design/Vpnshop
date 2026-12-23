// Process-local observations only. No identifiers, routes, credentials or response bodies.
const bounds = [0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 30];
export function integrationMetrics(service: "panel_http" | "smtp") {
  const counters = { ok:0, auth:0, limited:0, rejected:0, server:0, transport:0 };
  const buckets = bounds.map(() => 0);
  let sum = 0, count = 0;
  function record(start: number, result: keyof typeof counters) {
    const elapsed = (performance.now() - start) / 1000;
    sum += elapsed;
    count++;
    counters[result]++;
    bounds.forEach((bound, i) => { if (elapsed <= bound) buckets[i]!++; });
  }
  const name = "mzt_" + service;
  return {
    record,
    render: () => [
      "# TYPE " + name + "_total counter",
      ...Object.entries(counters).map(([key,value]) => `${name}_total{result="${key}"} ${value}`),
      "# TYPE " + name + "_seconds histogram",
      ...bounds.map((bound,i) => `${name}_seconds_bucket{le="${bound}"} ${buckets[i]}`),
      `${name}_seconds_bucket{le="+Inf"} ${count}`,
      `${name}_seconds_count ${count}`,
      `${name}_seconds_sum ${sum}`,
    ].join("\n"),
  };
}
export const panelHttp = integrationMetrics("panel_http");
export const smtp = integrationMetrics("smtp");
let retries = 0;
export function recordMailRetry() { retries++; }
export function mailMetrics() { return smtp.render() + "\nmzt_smtp_retries_total " + retries + "\n"; }
