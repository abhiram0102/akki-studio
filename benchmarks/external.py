"""Run one predeclared mutation against a local, explicitly selected project slice."""
import asyncio
import json
from pathlib import Path
import sys

from run import Job, build, imports, run_trace_sandboxed
from harness.localization import rank


async def evaluate(spec, check):
    root = Path(spec["root"])
    files = {p: (root / p).read_text(encoding="utf8") for p in spec["files"]}
    if "stop_before" in spec:
        path = spec["focus"]
        prefix, marker, _ = files[path].partition(spec["stop_before"])
        if not marker:
            raise ValueError("Unknown suite boundary")
        files[path] = prefix
    job = Job(repo_id="external", task_prompt=spec["issue"], files=files,
              mode="eval", focus=spec["focus"], links=imports(files), max_retries=0)
    clean = await run_trace_sandboxed(job, {})
    if not clean["passed"]:
        raise RuntimeError(clean["tail"][-900:])
    target = spec["target"]
    before, after = spec["mutation"]
    if files[target].count(before) != 1:
        raise ValueError("Expected one mutation site")
    job = job.model_copy(update={"files":{**files, target: files[target].replace(before, after)}})
    broken = await run_trace_sandboxed(job, {}, coverage=True)
    if (not broken["failures"] or "passed" not in broken["cases"].values()
            or broken["cases"].keys() != clean["cases"].keys()):
        raise RuntimeError("Expected the same suite with both passing and failing tests")
    from harness.localization import differential
    peaks = differential(job, broken)
    if not peaks:
        raise RuntimeError("Missing differential")
    if check:
        print(spec["name"],len(clean["cases"]),len(broken["failures"]),len(peaks),flush=True)
        return
    calls = []
    state = await build(job, None, usage=calls).ainvoke(dict(repo_id=job.repo_id,
        task_prompt=job.task_prompt,mode=job.mode,token_budget=job.token_budget,
        max_retries=0,retry_count=0,hops=1,hashes=[],failure_history=[],signatures=[],
        approval_status="pending",final_status="running",stop=""))
    if len(calls) != 2 or state["baseline"]["peaks"] != peaks:
        raise RuntimeError("Unstable coverage or unexpected call count")
    passed = state["final_status"] == "fixed"
    if passed:
        result = await run_trace_sandboxed(job, state["changes"])
        passed = result["passed"] and result["cases"] == clean["cases"]
    print(json.dumps(dict(project=spec["name"], files=len(files), tests=len(clean["cases"]),
        failing=len(broken["failures"]), before=rank(job,broken)[0]==target,
        top=state["suspects"][0]==target, diagnosis=state.get("diagnosis")==target,
        passed=passed, exact=state.get("changes",{})=={target:files[target]},
        tokens=sum(c[k] for c in calls for k in ("prompt_tokens","completion_tokens")),
        calls=calls)),flush=True)


if __name__ == "__main__":
    for spec in json.loads(Path(sys.argv[1]).read_text()):
        asyncio.run(evaluate(spec, "--check" in sys.argv))
