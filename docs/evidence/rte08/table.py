"""Regenerate the comparison from the per-run review records."""
import json
import statistics
from pathlib import Path


def tables(records):
    datasets = {}
    for item in records:
        row = item["data"]
        if item["scenario"] == "meta":
            continue
        assert row["seconds"] >= 899.99 and row["expected"] == row["jobs"] and not row["errors"]
        datasets[item["scenario"],item["variant"],item["repeat"]] = row

    def pair(scenario, value, digits=2, worst=False):
        values = []
        for variant in ("baseline","candidate"):
            samples = [value(datasets[scenario,variant,i]) for i in (1,2)]
            values.append(f"{(max if worst else statistics.mean)(samples):.{digits}f}")
        return " → ".join(values)

    print("# Сводные показатели RTE-08\n")
    print("В ячейке v2.4.1 → кандидат. Среднее двух отдельных оценок, для максимума худший из двух. "
          "CPU в процентах одного ядра, память в МиБ. CPU-секунды рассчитаны по разности счётчиков. "
          "Временные распределения взяты из фактических интервалов выборки.\n")
    scenarios = ["clean","retained","ordinary","parallel","rare","dense","busy","backlog","control","overlap","mock"]
    assert len(datasets)==4*len(scenarios)
    for stride,label in [("1","100 мс"),("10","1 с")]:
        print(f"## CPU, {label}\n\n|Сценарий|Mean|p95|p99|max|\n|---|---:|---:|---:|---:|")
        for s in scenarios:
            print("|"+s+"|"+"|".join(pair(s,lambda d:d["total"][stride][i],worst=i==4) for i in (0,2,3,4))+"|")
    print("\n## Стоимость окна\n\n|Сценарий|CPU·с|Memory mean|PSS mean|SQL calls|Пики|Секунд в пиках|CFS периодов|\n|---|---:|---:|---:|---:|---:|---:|---:|")
    for s in scenarios:
        print("|"+s+"|"+"|".join(pair(s,f,1) for f in (
            lambda d:d["total"]["seconds"],lambda d:d["total"]["memory"][0],lambda d:d["total"]["pss"][0],
            lambda d:sum(x[1] for x in d["sql"]),lambda d:d["peakCount"],lambda d:d["peakTime"],
            lambda d:d["total"]["throttles"]))+"|")
    print("\n## API, мс\n\n|Сценарий|Контур|Запросов за окно|p50|p95|p99|\n|---|---|---:|---:|---:|---:|")
    for s in ["ordinary","parallel","backlog","control","overlap"]:
        for k in ["public","admin"]:
            print("|"+s+"|"+k+"|"+pair(s,lambda d:d[k][0],0)+"|"+"|".join(
                pair(s,lambda d:d[k][1][i]) for i in (1,2,3))+"|")


if __name__=="__main__":
    tables([json.loads(line) for line in Path(__file__).with_name("runs.jsonl").read_text().splitlines()])
