"""Generate promtool test cases for the deployed rules. No production clock changes."""
import json

# name, for (seconds), severity, group, annotation
rules = [
    ("WorkerHeartbeat", 60, "warning", "fulfillment", "Ready worker heartbeat older than 60 seconds"),
    ("WorkerHeartbeatCritical", 120, "critical", "fulfillment", "Fulfillment worker stalled"),
    ("RemnawaveDegraded", 180, "warning", "fulfillment", "Panel observations missing, stale, or requiring review"),
    ("RemnawaveDegradedCritical", 600, "critical", "fulfillment", "No recent Remnawave observations while tasks wait"),
    ("WalArchiveLag", 180, "warning", "backup", "Confirmed archived WAL is delayed"),
    ("WalArchiveRpoCritical", 60, "critical", "backup", "Point-in-time recovery lag exceeds RPO target"),
]


def scenario(name, age, queue, enabled, firing):
    series = {key: f"{age}x20 1x2" for key in
              ("worker_heartbeat_age_seconds", "panel_observation_age_seconds", "wal_archive_age_seconds")}
    series.update(queue_depth=f"{queue}x23", panel_enabled=f"{enabled}x23", backup_enabled=f"{enabled}x23")
    tests = []
    for index, (alert, delay, severity, group, summary) in enumerate(rules):
        expected = {"exp_labels": {"severity": severity, "group": group}, "exp_annotations": {"summary": summary}}
        for t in sorted({delay-30, delay, 600, 630}):
            active = index in firing and delay <= t <= 600
            tests.append(dict(eval_time=f"{t}s", alertname=alert, exp_alerts=[expected] if active else []))
    return dict(name=name, interval="30s", input_series=[dict(series="mzt_"+k, values=v) for k, v in series.items()],
                alert_rule_test=tests)


print(json.dumps(dict(rule_files=["/etc/prometheus/alerts.yml"], evaluation_interval="30s", tests=[
    scenario("missing with work", -1, 1, 1, range(6)),
    scenario("missing without work", -1, 0, 1, [0, 2, 4, 5]),
    scenario("disabled integrations", -1, 1, 0, [0, 1]),
    scenario("stale with work", 1000, 1, 1, range(6)),
    scenario("stale without work", 1000, 0, 1, [0, 1, 2, 4, 5]),
    scenario("fresh", 0, 1, 1, []),
])))
