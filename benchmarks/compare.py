"""Validate and summarize paired reports, including all failed attempts."""
import json
from pathlib import Path
from statistics import median

ROOT = Path(__file__).parent


def load(name):
    rows = {}
    for line in (ROOT / (name + ".jsonl")).read_text(encoding="utf-8-sig").splitlines():
        row = json.loads(line)
        key = row.get("project") or row["task"]
        if key in rows or len(row["calls"]) != 2:
            raise ValueError(f"Unexpected trial count for {key}")
        counts = [call[k] for call in row["calls"] for k in ("prompt_tokens", "completion_tokens")]
        if any(type(n) is not int or n < 0 for n in counts) or sum(counts) != row["tokens"]:
            raise ValueError(f"Invalid usage for {key}")
        rows[key] = row
    return rows


def compare(reports, expected):
    original = load(reports[0])
    models = {call["model"] for r in original.values() for call in r["calls"]}
    if len(models) != 1 or set(original) != expected:
        raise ValueError("Unexpected model or task set")
    for name in reports:
        rows = load(name)
        if rows.keys() != original.keys():
            raise ValueError("Missing paired trials")
        top = diagnosis = 0
        for key, row in rows.items():
            if any(c["model"] not in models for c in row["calls"]):
                raise ValueError("Model changed")
            for field in ("target", "tests", "files", "failing"):
                if row.get(field) != original[key].get(field):
                    raise ValueError(f"{field} mismatch for {key}")
            target = row.get("target", True)
            top += row["top"] == target
            diagnosis += row["diagnosis"] == target
        tokens = [row["tokens"] for row in rows.values()]
        passed = sum(row["passed"] for row in rows.values())
        print(name, "top", top, "diagnosis", diagnosis, "passed", passed,
              "total", sum(tokens), "median", median(tokens))


if __name__ == "__main__":
    tasks = json.loads((ROOT / "repair" / "tasks.json").read_text())
    compare(["differential", "flow-pilot", "flow-intermediate", "flow"],
            {task["name"] for task in tasks})
    compare(["history-before", "history-pilot", "history-intermediate", "history-slice", "history-fallback",
             "history-after"], {"AKKI", "packaging", "humanize"})
