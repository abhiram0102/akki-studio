"""SSE endpoints for the local, single-process Studio API."""
import json
import asyncio
from harness import knowledge
import logging
import os
from uuid import UUID, uuid4

from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse
from langgraph.checkpoint.sqlite.aio import AsyncSqliteSaver
from langgraph.types import Command
from pydantic import BaseModel, StrictBool

from harness.graph import build
from harness.state import Job

router = APIRouter(prefix="/api/protected/assistant")
DB = os.getenv("HARNESS_DB","harness.db")
active = set()


class Decision(BaseModel):
    approved: StrictBool
    checkpoint: str


def frame(kind, **data):
    return f"event: {kind}\ndata: {json.dumps(data,ensure_ascii=True)}\n\n"


def snapshot(state):
    s = state.values
    return dict(checkpoint=state.config["configurable"]["checkpoint_id"],
                at=state.created_at, next=list(state.next), retry=s.get("retry_count",0),
                selected=s.get("selected",[]), verification=s.get("verification"),
                diff=s.get("proposed_diff"),plan=s.get("plan"),answer=s.get("answer"),
                report=s.get("report"),status=s.get("final_status"),model=s.get("model"),
                calls=s.get("calls", []),pending=bool(state.interrupts),approval=s.get("approval_status"))


def config(key):
    return {"configurable":{"thread_id":str(key)},"recursion_limit":64}


def stream(key, job=None, decision=None):
    async def events():
        if key in active:
            yield frame("error",message="Run already active")
            return
        active.add(key)
        try:
            async with AsyncSqliteSaver.from_conn_string(DB) as saver:
                calls = []
                graph = build(job,saver,usage=calls)
                cfg = config(key)
                if decision:
                    state = await graph.aget_state(cfg)
                    if not state.interrupts or snapshot(state)["checkpoint"]!=decision.checkpoint:
                        yield frame("error",message="Approval expired or already handled")
                        return
                    initial = Command(resume=decision.approved)
                else:
                    recalled=await asyncio.to_thread(knowledge.recall,job,str(key))
                    initial = dict(memory_id=job.memory_id or "",memory_base=job.memory_base,recalled=recalled,repo_id=job.repo_id,task_prompt=job.task_prompt,mode=job.mode,
                                   token_budget=job.token_budget,max_retries=job.max_retries,
                                   retry_count=0,hops=1,hashes=[],failure_history=[],signatures=[],
                                   approval_status="pending",final_status="running",stop="")
                yield frame("run",run_id=str(key),recalled=[] if decision else recalled)
                async for event in graph.astream_events(initial,cfg,version="v2"):
                    name = event["name"]
                    if name not in graph.nodes or event["metadata"].get("langgraph_node")!=name:
                        continue
                    if event["event"]=="on_chain_start":
                        yield frame("node_start",node=name)
                    if event["event"]!="on_chain_end":
                        continue
                    update = event["data"].get("output") or {}
                    yield frame("node_end",node=name)
                    if name=="pack_context":
                        yield frame("subgraph_packed",paths=update["selected"],byte_bound=update["tokens_used"])
                    if name=="sandbox_verify":
                        yield frame("verify_result",**update["verification"])
                state = await graph.aget_state(cfg)
                if job:
                    await asyncio.to_thread(knowledge.record_job,job,str(key),state.values)
                elif state.values.get("memory_id") and state.values.get("approval_status")=="approved":
                    await asyncio.to_thread(knowledge.record_approval,str(key),state.values)
                result = snapshot(state)
                if calls:
                    result["calls"] = calls
                if state.interrupts:
                    yield frame("approval_required",**result)
                else:
                    if state.values.get("approval_status")=="approved" and result["status"]=="fixed":
                        result["changes"]=state.values["changes"]
                    yield frame("done",**result)
        except HTTPException as exc:
            yield frame("error",message=exc.detail)
        except Exception as exc:
            logging.error("Harness %s failed (%s)",key,type(exc).__name__)
            yield frame("error",message=f"Run stopped ({type(exc).__name__}). Check model and worker availability.")
        finally:
            active.discard(key)

    return StreamingResponse(events(),media_type="text/event-stream",
                             headers={"Cache-Control":"no-store","X-Accel-Buffering":"no"})


@router.post("/stream")
async def start(job: Job):
    return stream(uuid4(),job)


@router.post("/{key}/resume")
async def resume(key: UUID, decision: Decision):
    return stream(key,decision=decision)


@router.get("/{key}/history")
async def history(key: UUID):
    async with AsyncSqliteSaver.from_conn_string(DB) as saver:
        graph = build(None,saver)
        items = [snapshot(s) async for s in graph.aget_state_history(config(key)) if s.values]
        if not items:
            raise HTTPException(404,"No checkpoint found")
        return items[::-1]


@router.delete("/{key}")
async def discard(key: UUID):
    if key in active:
        raise HTTPException(409,"Run still active")
    async with AsyncSqliteSaver.from_conn_string(DB) as saver:
        await saver.setup()
        await saver.adelete_thread(str(key))
    return {"deleted":True}
