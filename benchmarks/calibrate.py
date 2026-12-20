"""Offline sensitivity analysis. Never feeds targets into a repair job."""
import asyncio
from itertools import product
import json
from statistics import mean

from run import ROOT, load, run_trace_sandboxed
from harness.localization import trace_rank


async def main():
    tasks = json.loads((ROOT / "tasks.json").read_text())
    grid = list(product((1.2, 0.6, 2.0), (0.75, 0.0, 0.4, 1.0)))
    ranks = {}
    for task in tasks:
        job = load(task, "compact_trace")
        baseline = await run_trace_sandboxed(job, {})
        if baseline["passed"] or not baseline["frames"]:
            raise ValueError("Expected failing replay")
        ranks[task["name"]] = {
            params: trace_rank(job, baseline, *params).index(task["target"]) + 1
            for params in grid
        }

    def objective(names, params):
        values = [ranks[name][params] for name in names]
        return sum(v == 1 for v in values), mean(1 / v for v in values)

    # Resolve ties in grid order, starting with the shipped defaults.
    held = []
    for name, row in ranks.items():
        params = max(grid, key=lambda p: objective(ranks.keys() - {name}, p))
        held.append(row[params])
        print(name, "train choice", params, "held-out rank", row[params])
    print("LOO top1", held.count(1), "MRR", mean(1 / v for v in held))
    for params in grid:
        print(params, "descriptive top1, MRR", objective(ranks, params))


if __name__ == "__main__":
    asyncio.run(main())
