"""Validate repository execution and proxy to the isolated worker."""
import re
import asyncio
import json
from harness import knowledge
from harness.state import MemoryScope
from typing import Literal
from fastapi.responses import StreamingResponse
from fastapi import Depends, HTTPException
from pydantic import BaseModel
import httpx


class Request(MemoryScope):
    model_config={"extra":"ignore"}
    files: dict[str, str]
    mode: Literal["trace","pipeline","script","suite","node","node-suite"]
    edges: list[tuple[int,int]] = []
    steps: list[tuple[str, str]] = []
    parallel: bool = False
    binary: dict[str, str] = {}
    source: str = ""
    target: str = ""
    name: str = ""
    condition: str = ""
    module: str = ""
    input: dict | list = {}


def install_python(app,user):
    @app.post("/api/protected/python-studio")
    async def action(req:Request,current=Depends(user)):
        repository = req.mode in ("trace","pipeline","script","suite","node","node-suite")
        if repository:
            if len(req.files)+len(req.binary)>10000 or sum(len(x.encode()) for x in
                    [*req.files.values(), *req.binary.values()])>42000000:
                raise HTTPException(413,"Run up to 10,000 files and 42 MB including encoded binaries.")
            if any(not re.fullmatch(r'[^\\:\x00-\x1f]{1,500}',path) or
                   any(p in ("",".","..") for p in path.split("/"))
                   for path in [*req.files,*req.binary]):
                raise HTTPException(422,"Invalid repository path.")
        else:
            raise HTTPException(422,"Unknown execution mode.")
        if req.mode=="trace":
            if not 1<=len(req.steps)<=128 or len(req.edges)>512:
                raise HTTPException(422,"Select up to 128 functions and 512 connections.")
            async def stream():
                async with httpx.AsyncClient(timeout=32,trust_env=False) as client:
                    async with client.stream("POST","http://python-studio:8080/run",json=req.model_dump(exclude={"memory_id","memory_base"})) as response:
                        response.raise_for_status()
                        frames=[]
                        async for line in response.aiter_lines():
                            if not line:
                                continue
                            if req.memory_id:
                                event=json.loads(line)
                                if event.get("kind") in ("call","return","error") and len(frames)<128:
                                    frames.append({k:event.get(k) for k in ("kind","path","name","line")})
                                if event.get("kind")=="done":
                                    await asyncio.to_thread(knowledge.execution,req,event,frames)
                            yield line+"\n"
            return StreamingResponse(stream(),media_type="application/x-ndjson",headers={"X-Accel-Buffering":"no"})
        if repository or req.mode in ("run","test","invoke"):
            try:
                async with httpx.AsyncClient(timeout=32,trust_env=False) as client:
                    r=await client.post("http://python-studio:8080/run",json=req.model_dump(exclude={"memory_id","memory_base"}))
                    if r.status_code==400:
                        raise HTTPException(422,"Check paths, package names, selected targets and payload size.")
                    r.raise_for_status()
                    result=r.json()
                    await asyncio.to_thread(knowledge.execution,req,result,[])
                    return result
            except httpx.HTTPError:
                raise HTTPException(503,"Python worker unavailable or busy. Retry after the current run.")
