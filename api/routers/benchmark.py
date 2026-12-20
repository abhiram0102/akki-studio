"""Opt-in evaluation. The local operator supplies the case bundle."""
import asyncio
import json
from pathlib import Path
import time

from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse

from harness.agents import Budget, critic_agent, patch_agent, verifier_agent
from harness.investigation import investigate
from harness.state import Job
from harness.tools import digest, test_file
from routers.assistant import frame, DB

router=APIRouter(prefix="/api/protected/benchmark")
bundle=Path("/tmp/studio-eval.json")
results=Path(DB).with_name("benchmark.json")
lock=asyncio.Lock()
progress={}


@router.get("")
async def read():
    rows=json.loads(results.read_text()) if results.exists() else []
    if lock.locked() and progress.get("completed")==0:
        rows=[]
    return {"available":bundle.exists(),"rows":rows,"running":lock.locked(),"progress":progress}


@router.post("")
async def benchmark():
    if not bundle.exists():
        raise HTTPException(404,"No local benchmark installed")
    if lock.locked():
        raise HTTPException(409,"Benchmark is already running")
    cases=json.loads(bundle.read_text())
    async def stream():
        async with lock:
            rows=[]
            progress.update(completed=0,total=2*len(cases))
            for i,item in enumerate(cases):
                label=item["label"]
                job=Job(repo_id="AKKI",mode="eval",token_budget=14500,
                        **{k:item[k] for k in ("files","focus","links","task_prompt")})
                progress.update(arm="Baseline",label=label)
                yield frame("case",label=label,index=i+1,total=len(cases))
                events=[]
                async def emit(kind,**data):
                    if kind=="handoff":
                        events.append(data["agent"])
                budget=Budget()
                findings=await investigate(job,{"target_scope":[]},True,budget,emit)
                baseline=findings["evidence"]
                failing=[k for k,v in baseline["cases"].items() if v!="passed"]
                if len(failing)!=1 or not failing[0].endswith(label):
                    yield frame("error",message="Baseline mismatch for "+label)
                    return
                investigation=list(events)
                # Alternate order to distribute cache effects. Both arms get one patch attempt.
                for arm in (["single","team"] if i%2==0 else ["team","single"]):
                    start=time.monotonic()
                    progress.update(arm=arm,label=label)
                    yield frame("arm",label=label,arm=arm)
                    row=dict(module=job.focus.partition(":")[0],case=label,arm=arm,source=item["origin"],focus=job.focus,source_hash=digest(job.files[job.focus.partition(":")[0]]),tests=len(baseline["cases"]),
                             baseline=failing,passed=False,accepted=False)
                    budget=Budget(calls=2)
                    shared=investigation if arm=="team" else []
                    events.clear()
                    try:
                        context=findings["context"]
                        if arm=="single":
                            # Fixed-window source around the selected symbol, without graph neighbors.
                            path,_,symbol=job.focus.partition(":")
                            source=job.files[path]
                            offset=max(0,source.find("def "+symbol)-3500)
                            context=dict(paths=[path],excerpt=path+"\n"+source[offset:].encode()[:14500].decode(errors="ignore"))
                        row.update(context_bytes=len(context["excerpt"].encode()),selected=context["paths"])
                        role="single" if arm=="single" else "builder"
                        builder=patch_agent(job.files,budget,emit,role)
                        patch=await builder(job.task_prompt,dict(request=job.task_prompt,context=context["excerpt"],
                              paths=context["paths"],failure=baseline["tail"]))
                        row["diff_hash"]=digest(patch["diff"])
                        check=await verifier_agent(job,budget,emit)("Check all cases",dict(baseline=baseline,changes=patch["changes"]))
                        row.update(passed=check["passed"],regressions=check["regressions"],
                                   failed=[k for k,v in check["cases"].items() if v!="passed"])
                        if check["passed"] and arm=="team":
                            audit=await critic_agent(budget,emit)("Review candidate",dict(**patch,request=job.task_prompt,delta=check))
                            row.update(accepted=audit["verdict"]=="approve",audit=audit)
                        else:
                            row["accepted"]=check["passed"]
                    except (ValueError,SyntaxError,HTTPException,TimeoutError) as exc:
                        row["error"]=exc.detail if isinstance(exc,HTTPException) else type(exc).__name__
                        if type(exc) is ValueError:
                            row["error"]=str(exc)[:180]
                    row.update(seconds=round(time.monotonic()-start,2),calls=budget.usage,agents=shared+events)
                    rows.append(row)
                    tmp=results.with_suffix(".tmp")
                    tmp.write_text(json.dumps(rows))
                    tmp.replace(results)
                    progress.update(completed=len(rows))
                    yield frame("row",**row)
            yield frame("done",total=len(rows))
    return StreamingResponse(stream(),media_type="text/event-stream",headers={"Cache-Control":"no-store"})
