import asyncio
from harness import knowledge
import hashlib
import json
import logging
from uuid import UUID, uuid4

from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse
from langgraph.checkpoint.sqlite.aio import AsyncSqliteSaver
from langgraph.types import Command
from pydantic import BaseModel, Field

from harness.agents import Budget
from harness.supervisor import TeamJob, supervisor
from .assistant import DB, active, config, frame

router=APIRouter(prefix="/api/protected/team")


class Reply(BaseModel):
    job: TeamJob
    checkpoint: str
    answer: str=Field(min_length=1,max_length=4000)


def stream(key,job,reply=None):
    async def events():
        if key in active:
            yield frame("error",message="Run already active")
            return
        active.add(key)
        queue=asyncio.Queue()
        async def emit(kind,**data):
            queue.put_nowait(frame(kind,**data))
        try:
            identity=hashlib.sha256(json.dumps(job.model_dump(),sort_keys=True).encode()).hexdigest()
            async with AsyncSqliteSaver.from_conn_string(DB) as saver:
                cfg=config(key)
                budget=Budget()
                graph=supervisor(job,budget,emit,saver)
                initial={"identity":identity}
                if reply:
                    prior=await graph.aget_state(cfg)
                    if (not prior.interrupts or prior.values.get("identity")!=identity or
                        prior.config["configurable"]["checkpoint_id"]!=reply.checkpoint):
                        yield frame("error",message="Expired checkpoint or workspace changed. Start again.")
                        return
                    saved=prior.values["meter"]
                    budget.__init__(saved["seconds"],saved["calls"],saved["chars"])
                    budget.base=job.memory_base
                    budget.usage=list(saved["usage"])
                    initial=Command(resume=reply.answer)
                budget.memory=await asyncio.to_thread(knowledge.recall,job,str(key))
                yield frame("run",run_id=str(key),recalled=budget.memory)
                task=asyncio.create_task(graph.ainvoke(initial,cfg))
                task.add_done_callback(lambda _:queue.put_nowait(None))
                try:
                    while (event:=await queue.get()) is not None:
                        yield event
                    await task
                finally:
                    task.cancel()
                    await asyncio.gather(task,return_exceptions=True)
                state=await graph.aget_state(cfg)
                await asyncio.to_thread(knowledge.record_job,job,str(key),state.values)
                result={k:state.values[k] for k in ("status","brief","answer","plan","verification","attempts","verdict") if state.values.get(k) or k=="attempts" and k in state.values}
                result["sources"]=state.values.get("context",{}).get("spans",[])
                result.update(run_id=str(key),checkpoint=state.config["configurable"]["checkpoint_id"],usage=budget.usage)
                if state.interrupts:
                    yield frame("approval_required",pending=state.interrupts[0].value,**result)
                else:
                    if result["status"]=="approved":
                        result["changes"]=state.values["changes"]
                    yield frame("done",**result)
        except HTTPException as exc:
            yield frame("error",message=exc.detail)
        except Exception as exc:
            logging.error("Supervisor %s failed (%s)",key,type(exc).__name__)
            message=str(exc)[:180] if isinstance(exc,ValueError) else type(exc).__name__
            yield frame("error",message="Stopped before applying changes. "+message)
        finally:
            active.discard(key)
    return StreamingResponse(events(),media_type="text/event-stream",headers={"Cache-Control":"no-store"})


@router.post("/stream")
async def start(job:TeamJob):
    return stream(uuid4(),job)


@router.post("/{key}/resume")
async def resume(key:UUID,reply:Reply):
    return stream(key,reply.job,reply)


@router.get("/{key}/evidence")
async def evidence_report(key: UUID):
    """Expose completed Ask evidence without private prompts or workspace files."""
    async with AsyncSqliteSaver.from_conn_string(DB) as saver:
        checkpoint = await saver.aget(config(key))
    values = checkpoint["channel_values"] if checkpoint else {}
    if values.get("status") not in ("answered", "needs evidence"):
        raise HTTPException(404, "Completed Ask run unavailable")
    return {"status":values["status"], "answer":values["answer"],
            "sources":values["context"].get("spans",[]),
            "usage":values["meter"]["usage"]}
