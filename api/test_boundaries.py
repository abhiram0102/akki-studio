"""Integration checks against the Compose worker and the two local stores."""
import asyncio
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import httpx
from langgraph.checkpoint.sqlite.aio import AsyncSqliteSaver
from langgraph.graph import START, END, StateGraph
from typing import TypedDict

from harness import knowledge


class Counter(TypedDict):
    count: int


class Boundaries(unittest.IsolatedAsyncioTestCase):
    async def test_worker_limits(self):
        probe="""import os, resource, json
from pathlib import Path
status = dict(l.split(':', 1) for l in Path('/proc/self/status').read_text().splitlines())
print(json.dumps(dict(uid=os.getuid(), gid=os.getgid(), working=Path.cwd().parent.as_posix(),
    seccomp=int(status['Seccomp']), no_new_privs=int(status['NoNewPrivs']),
    cpu=resource.getrlimit(resource.RLIMIT_CPU)[0],
    file_size=resource.getrlimit(resource.RLIMIT_FSIZE)[0],
    files=resource.getrlimit(resource.RLIMIT_NOFILE)[0])))
"""
        async with httpx.AsyncClient(timeout=35,trust_env=False) as client:
            r=await client.post("http://python-studio:8080/run",json=dict(
                files={"limits.py":probe},mode="script",module="limits.py",input={}))
            r.raise_for_status()
        self.assertTrue(r.json()["ok"])
        self.assertEqual(json.loads(r.json()["log"]),dict(uid=65534,gid=65534,working="/tmp",
            seccomp=2,no_new_privs=1,cpu=15,file_size=512000,files=96))

    async def test_independent_checkpoints_and_facts(self):
        with tempfile.TemporaryDirectory() as tmp:
            path=str(Path(tmp)/"harness.db")
            graph=StateGraph(Counter)
            graph.add_node("advance",lambda state:{"count":state["count"]+1})
            graph.add_edge(START,"advance")
            graph.add_edge("advance",END)
            def cfg(i):
                return {"configurable":{"thread_id":str(i)}}
            with patch.object(knowledge,"DB",path+".knowledge"):
                async with AsyncSqliteSaver.from_conn_string(path) as saver:
                    app=graph.compile(checkpointer=saver)
                    await asyncio.gather(*(app.ainvoke({"count":i},cfg(i)) for i in range(6)),
                        *(asyncio.to_thread(knowledge.decide,"workspace",f"decision {i}") for i in range(6)))
                    await saver.adelete_thread("0")
                    self.assertEqual(knowledge.inspect("workspace")["facts"],6)
                    knowledge.clear("workspace")
                    for i in range(1,6):
                        self.assertEqual((await app.aget_state(cfg(i))).values["count"],i+1)
