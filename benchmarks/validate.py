"""Verify the reference fix and all held-out checks without making a model call."""
import asyncio
import json

from run import ROOT, load, scoring, preflight
from harness.tools import run_trace_sandboxed

# Offline validation only. Neither the worker's buggy project nor the prompt
# contains this mapping, the gold path or the held-out assertions.
FIXES={
    "inventory":("requested >= available","requested > available"),
    "pagination":("start + size - 1","start + size"),
    "ledger":("ROUND_HALF_EVEN","ROUND_HALF_UP"),
    "routing":("unquote_plus","unquote"),
    "shipping":("fee(subtotal)","fee(discounted)"),
    "calendar":("value.replace(tzinfo=timezone.utc)","value.astimezone(timezone.utc)"),
    "leaderboard":('(p["score"], p["name"]), reverse=True','(-p["score"], p["name"])'),
    "cache":("now <= expires","now < expires"),
    "manifest":("[normalize(row) for row in distinct(rows)]","distinct(normalize(row) for row in rows)"),
    "telemetry":('if r.get("value")]', 'if r.get("value") is not None]'),
}


async def validate():
    tasks=json.loads((ROOT/"tasks.json").read_text())
    assert len(tasks)==len(FIXES)==10
    for task in tasks:
        await preflight(task)
        path=task["target"]
        job=load(task,"compact_trace")
        assert "test_extra.py" not in job.files
        before,after=FIXES[task["name"]]
        assert before in job.files[path]
        test=scoring(job,task)
        report=await run_trace_sandboxed(test,{path:job.files[path].replace(before,after)})
        if not report["passed"] or len(report["cases"])!=4:
            raise RuntimeError(task["name"]+" "+report["tail"])
        print(task["name"],"reference passed",flush=True)


if __name__=="__main__":
    asyncio.run(validate())
