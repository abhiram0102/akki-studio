"""Evaluate a Git parent with upstream regression tests. No mutation or retries."""
import asyncio
import json
from pathlib import Path
import sys

from run import Job, build, imports, run_trace_sandboxed


async def evaluate(case, check):
    files = case["files"]
    target = case["target"]
    job = Job(repo_id="history", mode="eval", task_prompt=case["issue"], files=files,
              focus=case["focus"], links=imports(files), max_retries=0)
    if check:
        red = await run_trace_sandboxed(job, {}, coverage=True)
        green = await run_trace_sandboxed(job, {target: case["reference"]})
        print(case["project"], len(files), len(red["cases"]), len(red["failures"]),
              len(red["spectra"]), green["passed"],flush=True)
        if (not red["failures"] or not green["passed"]
                or green["cases"].keys() != red["cases"].keys()):
            raise RuntimeError(red["tail"][-600:] + green["tail"][-600:])
        return
    calls = []
    state = await build(job, None, usage=calls).ainvoke(dict(repo_id=job.repo_id,
        task_prompt=job.task_prompt,mode=job.mode,token_budget=job.token_budget,
        max_retries=0,retry_count=0,hops=1,hashes=[],failure_history=[],signatures=[],
        approval_status="pending",final_status="running",stop=""))
    baseline = state["baseline"]
    grouped = bool(state.get("groups"))
    if len(calls) != (1 if grouped else 2) or not baseline["failures"]:
        raise RuntimeError("Expected failing baseline and a single repair attempt")
    passed = state["final_status"] == "fixed"
    if passed:
        verified = await run_trace_sandboxed(job, state["changes"])
        passed = verified["passed"] and verified["cases"].keys() == baseline["cases"].keys()
    print(json.dumps(dict(project=case["project"], files=len(files), tests=len(baseline["cases"]),
        failing=len(baseline["failures"]), top=state["suspects"][0]==target,
        diagnosis=None if grouped else state.get("diagnosis")==target, passed=passed,
        grouped=grouped,threshold_trials=state.get("verification",{}).get("baseline_diff",{}).get("threshold_trials",[]),
        failed_after=state.get("verification", {}).get("tests_failed"),
        edited_target=target in state.get("changes", {}),
        tokens=sum(c[k] for c in calls for k in ("prompt_tokens","completion_tokens")),
        calls=calls)),flush=True)


if __name__ == "__main__":
    for path in sys.argv[1:]:
        if path != "--check":
            asyncio.run(evaluate(json.loads(Path(path).read_text()), "--check" in sys.argv))
