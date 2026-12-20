"""Run inside the Studio API container. Only stdout receives the JSONL report."""
import argparse
import ast
import asyncio
import hashlib
import json
from pathlib import Path
from statistics import median
import sys

from harness.graph import build
from harness.state import Job
from harness.tools import run_trace_sandboxed

ROOT=Path(__file__).parent/"repair"
ARMS=("lexical","compact_trace")


def imports(files):
    links=set()
    for path,text in files.items():
        for node in ast.walk(ast.parse(text)):
            if isinstance(node,ast.ImportFrom) and node.module:
                other=node.module.replace(".","/")+".py"
                if other in files:
                    links.add((path,other))
    return sorted(links)


def load(task,arm):
    root=ROOT/task["name"]
    files={p.name:p.read_text(encoding="utf8") for p in sorted(root.glob("*.py"))}
    graph=arm=="compact_trace"
    return Job(repo_id="repair",mode="eval",files=files,focus="test_case.py",
               task_prompt=task["task"],differential=graph,max_retries=0,token_budget=6000,
               links=imports(files) if graph else [],
               trace={"steps":[["test_case","test_reported"]],"input":[]} if graph else None)


def scoring(job,task):
    hidden=(ROOT/task["name"]/"holdout.txt").read_text(encoding="utf8")
    return job.model_copy(update={"trace":None,"files":{**job.files,"test_extra.py":hidden}})


async def preflight(task):
    job=load(task,ARMS[1])
    baseline=await run_trace_sandboxed(job,{})
    cases=baseline["cases"]
    if (baseline["passed"] or len(cases)!=2 or cases.get("test_case.py::test_existing")!="passed"
            or cases.get("test_case.py::test_reported")=="passed" or not baseline["frames"]):
        raise RuntimeError(f'{task["name"]}: invalid baseline {cases}, {len(baseline["frames"])} frames')
    print(task["name"],"baseline verified",len(baseline["frames"]),"events",file=sys.stderr,flush=True)


async def trial(task,arm):
    job=load(task,arm)
    calls=[]
    state=await build(job,None,usage=calls).ainvoke(dict(repo_id=job.repo_id,
        task_prompt=job.task_prompt,mode=job.mode,token_budget=job.token_budget,
        max_retries=0,retry_count=0,hops=1,hashes=[],failure_history=[],signatures=[],
        approval_status="pending",final_status="running",stop=""))
    if len(calls)!=2 or state["retry_count"] or state["baseline"]["passed"]:
        raise RuntimeError("Expected one planning call and one patch call on failing input")
    if job.trace and not state["baseline"]["frames"]:
        raise RuntimeError("Trace unavailable")
    visible=state["final_status"]=="fixed"
    passed=False
    if visible:
        verified=await run_trace_sandboxed(scoring(job,task),state["changes"])
        required={"test_case.py::test_reported","test_case.py::test_existing",
                  "test_extra.py::test_boundary","test_extra.py::test_alternate"}
        passed=verified["passed"] and set(verified["cases"])==required
    measured=[v[k] for v in calls for k in ("prompt_tokens","completion_tokens")]
    total=sum(measured) if all(type(n) is int and n>=0 for n in measured) else None
    return dict(task=task["name"],arm=arm,top=state["suspects"][0],
                diagnosis=state.get("diagnosis"),target=task["target"],selected=state["selected"],calls=calls,tokens=total,
                events=len(state["baseline"]["frames"]),passed=passed,visible=visible,
                reason="pass" if passed else "holdout" if visible else state.get("stop") or "visible tests",
                patch_sha256=hashlib.sha256(state["proposed_diff"].encode()).hexdigest()
                    if state.get("proposed_diff") else None)


def summary(rows,tasks,arms=ARMS):
    expected={(t["name"],a) for t in tasks for a in arms}
    if len(rows)!=len(expected) or {(r["task"],r["arm"]) for r in rows}!=expected:
        raise ValueError("Incomplete or duplicate pairs")
    targets={t["name"]:t["target"] for t in tasks}
    for row in rows:
        if row["target"]!=targets[row["task"]] or len(row["calls"])!=2:
            raise ValueError("Unexpected target or call count")
        counts=[call[k] for call in row["calls"] for k in ("prompt_tokens","completion_tokens")]
        total=sum(counts) if all(type(n) is int and n>=0 for n in counts) else None
        if row["tokens"]!=total:
            raise ValueError("Token count differs from provider usage")
    for arm in arms:
        rs=[r for r in rows if r["arm"]==arm]
        values=[r["tokens"] for r in rs]
        print(arm,len(rs),"pass",sum(r["passed"] for r in rs),
              "top1",sum(r["top"]==r["target"] for r in rs),
              "diagnosis",sum(r.get("diagnosis")==r["target"] for r in rs) if arm=="compact_trace" else "-",
              "median",median(values) if None not in values else "unknown",file=sys.stderr)


async def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--check",action="store_true")
    parser.add_argument("--report",type=Path)
    parser.add_argument("--compact-only",action="store_true")
    args=parser.parse_args()
    arms=ARMS[1:] if args.compact_only else ARMS
    tasks=json.loads((ROOT/"tasks.json").read_text())
    if args.report:
        rows=[json.loads(line) for line in args.report.read_text(encoding="utf-8-sig").splitlines()]
        summary(rows,tasks,("lexical","graph_trace") if any(r["arm"]=="graph_trace" for r in rows) else arms)
        return
    for task in tasks:
        await preflight(task)
    if args.check:
        return
    rows=[]
    for i,task in enumerate(tasks):
        for arm in (arms if i%2==0 else arms[::-1]):
            row=await trial(task,arm)
            print(json.dumps(row,sort_keys=True),flush=True)
            rows.append(row)
    summary(rows,tasks,arms)


if __name__=="__main__":
    asyncio.run(main())
